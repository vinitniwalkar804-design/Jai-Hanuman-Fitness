import { env } from './lib/env';
import './App.css';

export default function App() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <p className="app-eyebrow">Foundation build</p>
        <h1>{env.appName}</h1>
        <p className="app-lede">
          Administrator and trainer dashboard. This package currently contains the repository
          scaffold only; business features are not implemented in this phase.
        </p>
      </header>

      <section className="app-card" aria-labelledby="scaffold-status-heading">
        <h2 id="scaffold-status-heading">Scaffold status</h2>
        <ul>
          <li>React, Vite and TypeScript toolchain configured</li>
          <li>ESLint, Prettier and Vitest configured</li>
          <li>Role-based access, management screens and reports planned, not implemented</li>
        </ul>
      </section>
    </div>
  );
}
