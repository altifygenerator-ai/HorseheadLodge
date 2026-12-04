import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import eventData from './legacy-events.json';

export type Post = {
  slug: string;
  title: string;
  published: string;
  modified: string;
  summary: string;
  body: string;
};

let loaded: Post[] | undefined;

export function archivedPosts() {
  loaded ??= JSON.parse(gunzipSync(readFileSync(join(process.cwd(), 'src/lib/legacy-posts.json.gz'))).toString('utf8'));
  return loaded!;
}

export const archivedEvents = eventData;
