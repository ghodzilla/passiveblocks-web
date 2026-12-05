import { IdeasApp } from '@/components/ideas/IdeasApp';
import { loadIdeas } from '@/lib/ideas/load';
import { enforceRegimePage } from '@/lib/regime/guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function IdeasPage() {
  await enforceRegimePage('/private/ideas');
  const loaded = await loadIdeas();
  if (loaded.status === 'ok') {
    return (
      <IdeasApp
        payload={loaded.payload}
        source={loaded.source}
        storedAsOf={loaded.storedAsOf}
        notice={null}
      />
    );
  }
  const notice = loaded.status === 'empty'
    ? {
        title: 'No ideas snapshot is saved yet.',
        body: 'Nothing on this page was filled in.',
      }
    : loaded.problem === 'missing_schema'
      ? {
          title: 'The ideas table is not set up yet.',
          body: 'Apply db/regime/008_ideas_snapshot.sql with the direct database connection. Nothing on this page was filled in.',
        }
      : {
          title: 'The ideas list could not be read.',
          body: 'Nothing on this page was filled in.',
        };
  return (
    <IdeasApp
      payload={{ meta: null, ideas: [] }}
      source="none"
      storedAsOf={null}
      notice={notice}
    />
  );
}
