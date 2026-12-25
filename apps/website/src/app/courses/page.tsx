import { getPublicMetadata } from '../../../lib/public-metadata';
import PublicLegacyClient from '../components/PublicLegacyClient';
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return getPublicMetadata('courses', {
    title: 'Astrology Courses | Astro Sushil',
    description: 'Learn Vedic astrology through structured courses from Astro Sushil.',
  });
}
export default function CoursesPage() {
  return <PublicLegacyClient page="courses" />;
}
