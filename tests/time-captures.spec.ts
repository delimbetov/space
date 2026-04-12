import fs from 'node:fs';
import path from 'node:path';

import { test } from '@playwright/test';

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

const CAPTURE_SIZE = 2048;
const TIMES = [0, 15, 60, 180, 600];

test('exports time-sampled render captures for manual inspection', async ({ page }) => {
  await page.goto('/');
  await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(1200);

  const outputDir = path.resolve('test-results', 'time-captures');
  fs.mkdirSync(outputDir, { recursive: true });

  for (const simulationTime of TIMES) {
    const payload = await page.evaluate(async ({ captureSize, time }) => {
      const host = (window as Window & {
        __spaceDiagnostics?: {
          captureFrameImageDataAtTime?: (simulationTime: number, captureSize?: number) => Promise<FrameCapture | null>;
          captureFrameDiagnosticsAtTime?: (simulationTime: number, captureSize?: number) => Promise<FrameDiagnostics | null>;
        };
      }).__spaceDiagnostics;

      if (!host?.captureFrameImageDataAtTime || !host?.captureFrameDiagnosticsAtTime) {
        throw new Error('Time-based frame capture hooks are unavailable.');
      }

      const diagnostics = await host.captureFrameDiagnosticsAtTime(time, captureSize / 4);
      const capture = await host.captureFrameImageDataAtTime(time, captureSize);
      if (!capture) {
        throw new Error(`Frame capture returned null for time ${time}.`);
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
        diagnostics,
        pngBase64: canvas.toDataURL('image/png').split(',')[1]
      };
    }, { captureSize: CAPTURE_SIZE, time: simulationTime });

    const outputPath = path.join(outputDir, `time-${String(simulationTime).padStart(4, '0')}.png`);
    fs.writeFileSync(outputPath, Buffer.from(payload.pngBase64, 'base64'));
    console.log(JSON.stringify({ simulationTime, outputPath, diagnostics: payload.diagnostics }, null, 2));
  }
});
