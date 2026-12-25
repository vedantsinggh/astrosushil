import Link from 'next/link';

export default function NotFound() {
  return (
    <main style={{ padding: '2rem' }}>
      <h1>Page not found</h1>
      <p>The requested page is not available in the migration foundation.</p>
      <Link href="/">Return home</Link>
    </main>
  );
}
