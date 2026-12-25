import type { Metadata } from 'next';
import { getPublicMetadata } from '../../../lib/public-metadata';

export async function dynamicMetadata(title: string, path: string): Promise<Metadata> {
  const metadata = await getPublicMetadata(path, { title });
  if (metadata.alternates?.canonical) return metadata;
  return { ...metadata, alternates: { canonical: `https://astrosushil.com${path}` } };
}
