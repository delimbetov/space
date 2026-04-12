import fs from 'node:fs';
import path from 'node:path';

import { expect, test, type TestInfo } from '@playwright/test';

type FrameDiagnostics = {
  width: number;
  height: number;
  brightPixelRatio: number;
  averageLuma: number;
  maxChannelValue: number;
};

type FrameCapture = {
  width: number;
  height: number;
  pixels: number[];
};

const RENDER_SIZE = 512;

test('real route renders visible scene pixels via high-resolution frame readback', async ({ page }, testInfo: TestInfo) => {
  await page.goto('/');
  await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(1200);

  const result = await page.evaluate(async (size) => {
    const diagnosticsHost = (window as Window & {
      __spaceDiagnostics?: {
        captureFrameDiagnostics?: (captureSize?: number) => Promise<FrameDiagnostics | null>;
        captureFrameImageData?: (captureSize?: number) => Promise<FrameCapture | null>;
        capturePresentedViewImageData?: (width?: number, height?: number) => Promise<FrameCapture | null>;
        setCameraViewPreset?: (preset: 'default' | 'topdown' | 'rear-quarter' | 'side') => Promise<void>;
        captureBackgroundImageData?: () => Promise<FrameCapture | null>;
      };
    }).__spaceDiagnostics;

    if (!diagnosticsHost?.captureFrameDiagnostics || !diagnosticsHost.captureFrameImageData || !diagnosticsHost.capturePresentedViewImageData) {
      throw new Error('Frame readback hooks are unavailable.');
    }

    const diagnostics = await diagnosticsHost.captureFrameDiagnostics(size);
    const capture = await diagnosticsHost.captureFrameImageData(size);
    const displayedCapture = await diagnosticsHost.capturePresentedViewImageData(1440, 960);

    if (!capture || !displayedCapture) {
      throw new Error('Frame capture returned null.');
    }

    const canvas = document.createElement('canvas');
    canvas.width = displayedCapture.width;
    canvas.height = displayedCapture.height;

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('2D canvas context unavailable.');
    }

    const imageData = new ImageData(
      new Uint8ClampedArray(displayedCapture.pixels),
      displayedCapture.width,
      displayedCapture.height
    );
    context.putImageData(imageData, 0, 0);

    const pixels = capture.pixels;
    const displayedPixels = displayedCapture.pixels;
    const cropStartX = Math.floor(capture.width * 0.28);
    const cropEndX = Math.floor(capture.width * 0.72);
    const cropStartY = Math.floor(capture.height * 0.28);
    const cropEndY = Math.floor(capture.height * 0.72);
    let centerBrightPixels = 0;
    let centerPixelCount = 0;
    let displayedBrightPixels = 0;
    let displayedLumaTotal = 0;
    let displayedMaxChannelValue = 0;

    for (let y = cropStartY; y < cropEndY; y += 1) {
      for (let x = cropStartX; x < cropEndX; x += 1) {
        const index = (y * capture.width + x) * 4;
        const red = pixels[index];
        const green = pixels[index + 1];
        const blue = pixels[index + 2];
        const maxChannel = Math.max(red, green, blue);
        const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;

        centerPixelCount += 1;
        if (maxChannel > 20 || luma > 14) {
          centerBrightPixels += 1;
        }
      }
    }

    for (let index = 0; index < displayedPixels.length; index += 4) {
      const red = displayedPixels[index];
      const green = displayedPixels[index + 1];
      const blue = displayedPixels[index + 2];
      const maxChannel = Math.max(red, green, blue);
      const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;

      if (maxChannel > 14 || luma > 10) {
        displayedBrightPixels += 1;
      }

      displayedMaxChannelValue = Math.max(displayedMaxChannelValue, maxChannel);
      displayedLumaTotal += luma;
    }

    return {
      diagnostics,
      displayedDiagnostics: {
        brightPixelRatio: displayedBrightPixels / (displayedCapture.width * displayedCapture.height),
        averageLuma: displayedLumaTotal / (displayedCapture.width * displayedCapture.height),
        maxChannelValue: displayedMaxChannelValue
      },
      centerBrightPixelRatio: centerPixelCount > 0 ? centerBrightPixels / centerPixelCount : 0,
      pngBase64: canvas.toDataURL('image/png').split(',')[1]
    };
  }, RENDER_SIZE);

  const outputPath = path.resolve('test-results', 'render-readback-validation.png');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, Buffer.from(result.pngBase64, 'base64'));

  if (testInfo.project.use.headless === false) {
    const views: Array<'default' | 'topdown' | 'rear-quarter' | 'side'> = ['default', 'topdown', 'rear-quarter', 'side'];

    for (const view of views) {
      await page.evaluate(async (preset) => {
        const diagnosticsHost = (window as Window & {
          __spaceDiagnostics?: {
            setCameraViewPreset?: (preset: 'default' | 'topdown' | 'rear-quarter' | 'side') => Promise<void>;
          };
        }).__spaceDiagnostics;

        if (!diagnosticsHost?.setCameraViewPreset) {
          throw new Error('Camera preset hook is unavailable.');
        }

        await diagnosticsHost.setCameraViewPreset(preset);
      }, view);

      await page.waitForTimeout(150);
      await page.screenshot({ path: path.resolve('test-results', `render-page-${view}.png`) });
      await page.locator('canvas').first().screenshot({ path: path.resolve('test-results', `render-canvas-${view}.png`) });
    }
  }

  expect(result.diagnostics).not.toBeNull();
  expect(result.diagnostics?.brightPixelRatio ?? 0).toBeGreaterThan(0.002);
  expect(result.diagnostics?.maxChannelValue ?? 0).toBeGreaterThan(24);
  expect(result.centerBrightPixelRatio).toBeGreaterThan(0.01);
});

test('exports the generated background texture for inspection', async ({ page }) => {
  await page.goto('/');
  await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(1200);

  const result = await page.evaluate(async () => {
    const diagnosticsHost = (window as Window & {
      __spaceDiagnostics?: {
        captureBackgroundImageData?: () => Promise<FrameCapture | null>;
      };
    }).__spaceDiagnostics;

    if (!diagnosticsHost?.captureBackgroundImageData) {
      throw new Error('Background readback hook is unavailable.');
    }

    const capture = await diagnosticsHost.captureBackgroundImageData();
    if (!capture) {
      throw new Error('Background capture returned null.');
    }

    const canvas = document.createElement('canvas');
    canvas.width = capture.width;
    canvas.height = capture.height;

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('2D canvas context unavailable.');
    }

    const imageData = new ImageData(new Uint8ClampedArray(capture.pixels), capture.width, capture.height);
    context.putImageData(imageData, 0, 0);

    return {
      pngBase64: canvas.toDataURL('image/png').split(',')[1]
    };
  });

  const outputPath = path.resolve('test-results', 'background-texture.png');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, Buffer.from(result.pngBase64, 'base64'));
});
