'use client';

import { lazy, Suspense } from 'react';
import LazySection from '../../components/LazySection';
import AboutAstrologer from '../../components/migrated/AboutAstrologer';
import OnlineAstrology from '../../components/migrated/OnlineAstrology';
import WebinarBanner from '../../components/migrated/WebinarBanner';

const ConsultationSection = lazy(() => import('../../components/migrated/ConsultationSection'));
const AstrologicalSolutions = lazy(() => import('../../components/migrated/AstrologicalSolutions'));
const KundliSection = lazy(() => import('../../components/migrated/KundliSection'));
const CourseSection = lazy(() => import('../../components/migrated/CourseSection'));
const FeaturedProducts = lazy(() => import('../../components/migrated/FeaturedProducts'));
const CelebritySection = lazy(() => import('../../components/migrated/CelebritySection'));
const TestimonialsSection = lazy(() => import('../../components/migrated/TestimonialsSection'));
const GuidingCarousel = lazy(() => import('../../components/migrated/Guiding'));
const Blogsection = lazy(() => import('../../components/migrated/Blogsection'));
const MediaSection = lazy(() => import('../../components/migrated/MediaSection'));
const FaqSection = lazy(() => import('../../components/migrated/FaqSection'));
const MediaPress = lazy(() => import('../../components/migrated/MediaPress'));

function Deferred({ children }: { children: React.ReactNode }) {
  return (
    <LazySection>
      <Suspense fallback={null}>{children}</Suspense>
    </LazySection>
  );
}

export default function HomepageSections() {
  return (
    <>
      <WebinarBanner />
      <AboutAstrologer />
      <Deferred>
        <CelebritySection />
      </Deferred>
      <Deferred>
        <AstrologicalSolutions />
      </Deferred>
      <Deferred>
        <MediaSection />
      </Deferred>
      <Deferred>
        <OnlineAstrology />
      </Deferred>
      <Deferred>
        <KundliSection />
      </Deferred>
      <Deferred>
        <ConsultationSection />
      </Deferred>
      <Deferred>
        <MediaPress />
      </Deferred>
      <Deferred>
        <CourseSection />
      </Deferred>
      <Deferred>
        <FeaturedProducts />
      </Deferred>
      <Deferred>
        <TestimonialsSection />
      </Deferred>
      <Deferred>
        <GuidingCarousel />
      </Deferred>
      <Deferred>
        <Blogsection />
      </Deferred>
      <Deferred>
        <FaqSection faqs={undefined} />
      </Deferred>
    </>
  );
}
