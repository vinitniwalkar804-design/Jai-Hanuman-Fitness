import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const values = [
  {
    title: 'Discipline',
    body: 'Sessions start on time, programmes follow a plan and progress is reviewed rather than guessed.',
  },
  {
    title: 'Craft',
    body: 'Coaching is a skill. Cues are precise, corrections are deliberate and every exercise has a purpose.',
  },
  {
    title: 'Community',
    body: 'A serious training floor should still feel welcoming. Members train together and respect the work.',
  },
] as const;

export default function AboutPage() {
  useDocumentTitle('About');

  return (
    <>
      <PageHeader
        eyebrow="About the gym"
        title="About Jai Hanuman Fitness"
        lede="A neighbourhood strength gym with a clear standard: train well, coach properly and keep showing up."
      />

      <div className="page-body">
        <div className="container">
          <div className="prose">
            <p>
              Jai Hanuman Fitness was planned around a simple observation: most people do not need
              more exercises — they need a structured place to practise the fundamentals. The gym
              pairs a focused training floor with coaching that treats technique as the first
              priority.
            </p>
            <p>
              Trainer profiles, branch details and membership plans are published from the same
              records used by the member portal and administrator console.
            </p>
          </div>

          <div className="card-grid card-grid--three mt-12">
            {values.map((value) => (
              <Card key={value.title} as="article">
                <h3>{value.title}</h3>
                <p>{value.body}</p>
              </Card>
            ))}
          </div>

          <p className="placeholder-note mt-12">
            Content note: gym history, milestones and team biographies await final copy and imagery
            from the owner. Nothing on this page represents live membership data.
          </p>
        </div>
      </div>
    </>
  );
}
