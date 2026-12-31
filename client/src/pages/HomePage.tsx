import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const pillars = [
  {
    title: 'Coaching that corrects',
    body: 'Every programme starts with movement quality. Trainers watch, cue and adjust so progress is built on positions you can trust.',
  },
  {
    title: 'A floor built for work',
    body: 'Free weights, racks and conditioning space arranged for focused sessions — not queues. The equipment plan is finalised with the gym owner.',
  },
  {
    title: 'Consistency over noise',
    body: 'Clear plans, visible progress and a community that notices when you show up. No gimmicks, no shortcuts, no wasted sessions.',
  },
] as const;

const platform = [
  {
    phase: 'Members',
    title: 'Member portal',
    body: 'Accounts, memberships, attendance history, payments and personal training requests.',
  },
  {
    phase: 'Coaching',
    title: 'Training and attendance',
    body: 'Trainer assignments, availability, session scheduling, check-ins and QR scanning.',
  },
  {
    phase: 'Operations',
    title: 'Administrator console',
    body: 'Branches, plans, members, subscriptions, payments, reports and notifications.',
  },
] as const;

export default function HomePage() {
  useDocumentTitle('Home');

  return (
    <div className="home">
      <section className="hero" aria-labelledby="hero-heading">
        <div className="container hero__grid">
          <div>
            <p className="eyebrow">Jai Hanuman Fitness · Coached training</p>
            <h1 id="hero-heading" className="hero__title">
              Strength is built <span className="hero__accent">one rep</span> at a time.
            </h1>
            <p className="lede">
              A premium training floor for people who want coached progress, honest programming and
              a room that takes the work seriously.
            </p>
            <div className="button-row">
              <Link to="/membership" className="button button--primary">
                Explore membership
              </Link>
              <Link to="/contact" className="button button--ghost">
                Visit the gym
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="pillars-heading">
        <div className="container">
          <div className="section__header">
            <p className="eyebrow">Why train here</p>
            <h2 id="pillars-heading">Built for people who show up.</h2>
            <p>
              Three principles shape the gym floor, the coaching and the way progress is tracked.
            </p>
          </div>

          <div className="card-grid card-grid--three">
            {pillars.map((pillar, index) => (
              <Card key={pillar.title} as="article">
                <p className="card__index">{String(index + 1).padStart(2, '0')}</p>
                <h3>{pillar.title}</h3>
                <p>{pillar.body}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section className="section section--muted" aria-labelledby="roadmap-heading">
        <div className="container split">
          <div>
            <p className="eyebrow">Connected platform</p>
            <h2 id="roadmap-heading">One system for the whole gym.</h2>
            <p className="lede">
              The public site, member dashboard and admin console share one API, one data model and
              one design system.
            </p>
          </div>

          <ol className="timeline">
            {platform.map((item) => (
              <li key={item.phase} className="timeline__item">
                <h3>{item.title}</h3>
                <p>
                  {item.phase} — {item.body}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section" aria-labelledby="cta-heading">
        <div className="container">
          <div className="cta-band">
            <div>
              <p className="eyebrow">Next step</p>
              <h2 id="cta-heading">Train with intent from day one.</h2>
              <p>
                Explore membership plans and branch details, then sign in to manage your account,
                attendance and training sessions.
              </p>
            </div>
            <Link to="/contact" className="button button--primary">
              Contact the gym
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
