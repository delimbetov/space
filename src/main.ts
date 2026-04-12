import './style.css';
import { initializeSolarSystemApp } from './solar-system';

const container = document.querySelector<HTMLDivElement>('#app');

if (!container) {
  throw new Error('Expected #app container.');
}

const searchParams = new URLSearchParams(window.location.search);
const testMode = searchParams.get('testMode') === 'logic';

initializeSolarSystemApp(container, { testMode }).catch((error: unknown) => {
  console.error(error);

  container.innerHTML = `
    <main class="unsupported-shell">
      <section class="unsupported-panel">
        <p class="eyebrow">Launch Failed</p>
        <h1>Unable to start the solar system demo.</h1>
        <p class="unsupported-copy">Open the browser console for more detail.</p>
      </section>
    </main>
  `;
});
