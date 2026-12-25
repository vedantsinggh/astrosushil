'use client';

import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

type DynamicProps = { initialData?: unknown };
export type PublicDynamicPageKey =
  | 'course'
  | 'webinar'
  | 'webinarSeries'
  | 'category'
  | 'product'
  | 'shop'
  | 'consultation'
  | 'appointment'
  | 'report';

const CourseDetails = dynamic(() => import('../../components/migrated/CourseDetails'));
const WebinarDetail = dynamic(() => import('../../components/migrated/WebinarDetail'));
const WebinarSeriesDetail = dynamic(() => import('../../components/migrated/WebinarSeriesDetail'));
const CategoryListing = dynamic(() => import('../../components/migrated/CategoryListing'));
const ProductDetail = dynamic(() => import('../../components/migrated/ProductDetailPage'));
const Shop = dynamic(() => import('../../components/migrated/Shop'));
const ConsultationDetail = dynamic(() => import('../../components/migrated/ConsultationDetailPage'));
const BookAppointment = dynamic(() => import('../../components/migrated/BookAppointment'));
const ReportDetails = dynamic(() => import('../../components/migrated/ReportsDetails'));
const pages = {
  course: CourseDetails,
  webinar: WebinarDetail,
  webinarSeries: WebinarSeriesDetail,
  category: CategoryListing,
  product: ProductDetail,
  shop: Shop,
  consultation: ConsultationDetail,
  appointment: BookAppointment,
  report: ReportDetails,
} as const;

export default function PublicDynamicClient({
  page,
  initialData,
}: {
  page: PublicDynamicPageKey;
  initialData?: unknown;
}) {
  const Component = pages[page] as unknown as ComponentType<DynamicProps>;
  return <Component initialData={initialData} />;
}
