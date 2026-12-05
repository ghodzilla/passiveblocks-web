import exampleJson from '../../fixtures/ideas.example.json';
import { openRegimeSql, regimeDatabaseUrl, safeDbMessage, storeProblem, type StoreProblem } from '@/lib/regime/db';
import { parseIdeasPayload, usesExampleFixture } from './parse';
import type { IdeasPayload } from './types';

export type IdeasLoad =
  | { status: 'ok'; source: 'database' | 'example'; payload: IdeasPayload; storedAsOf: string | null }
  | { status: 'empty' }
  | { status: 'problem'; problem: Extract<StoreProblem, 'missing_schema' | 'outage'> };

function examplePayload(): IdeasPayload {
  return parseIdeasPayload(exampleJson);
}

function storedAsOf(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === 'string' && value.trim()) return value;
  return null;
}

/**
 * Reads the latest ideas_snapshot row through REGIME_DATABASE_URL.
 * With no database URL, returns the committed example fixture.
 * A configured database that is empty or down does not fall back to the fixture.
 */
export async function loadIdeas(): Promise<IdeasLoad> {
  if (usesExampleFixture(regimeDatabaseUrl())) {
    return { status: 'ok', source: 'example', payload: examplePayload(), storedAsOf: null };
  }
  try {
    const sql = await openRegimeSql();
    if (!sql) return { status: 'ok', source: 'example', payload: examplePayload(), storedAsOf: null };
    const rows = await sql.query<{ as_of: Date | string; payload: unknown }>(
      'select as_of, payload from ideas_snapshot order by as_of desc, id desc limit 1',
    );
    if (rows.length === 0) return { status: 'empty' };
    return {
      status: 'ok',
      source: 'database',
      payload: parseIdeasPayload(rows[0].payload),
      storedAsOf: storedAsOf(rows[0].as_of),
    };
  } catch (error) {
    const problem = storeProblem(error);
    console.error(JSON.stringify({
      event: 'ideas_snapshot',
      problem,
      detail: safeDbMessage(error),
    }));
    return { status: 'problem', problem };
  }
}
