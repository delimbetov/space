import fs from 'node:fs';
import path from 'node:path';

import { chromium } from '@playwright/test';

const CAPTURE_SIZE = 2048;
const TIMES = [0, 15, 60, 180, 600];
const OUTPUT_DIR = path.resolve('test-results', 'time-captures');

const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist']
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.goto('http://127.0.0.1:4173/');
  await page.waitForTimeout(1800);

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const simulationTime of TIMES) {
    const payload = await page.evaluate(async ({ captureSize, time }) => {
      const host = window.__spaceDiagnostics;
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

    const outputPath = path.join(OUTPUT_DIR, `time-${String(simulationTime).padStart(4, '0')}.png`);
    fs.writeFileSync(outputPath, Buffer.from(payload.pngBase64, 'base64'));
    console.log(JSON.stringify({ simulationTime, outputPath, diagnostics: payload.diagnostics }, null, 2));
  }
} finally {
  await browser.close();
}
