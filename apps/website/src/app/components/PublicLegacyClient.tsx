'use client';

import dynamic from 'next/dynamic';

const AboutUs = dynamic(() => import('../../components/migrated/AboutUs'));
const ServicesGrid = dynamic(() => import('../../components/migrated/ServicesGrid'));
const ContactUs = dynamic(() => import('../../components/migrated/ContactUs'));
const TermsConditions = dynamic(() => import('../../components/migrated/TermsConditionsPage'));
const PrivacyPolicy = dynamic(() => import('../../components/migrated/PrivacyPolicyPage'));
const ShippingDeliveryPolicy = dynamic(() => import('../../components/migrated/ShippingDeliveryPolicyPage'));
const CancellationRefundPolicy = dynamic(
  () => import('../../components/migrated/CancellationRefundPolicyPage'),
);
const BlogsList = dynamic(() => import('../../components/migrated/BlogsList'));
const CoursesList = dynamic(() => import('../../components/migrated/CourseFeature'));
const WebinarsList = dynamic(() => import('../../components/migrated/WebinarsList'));
const ProductsList = dynamic(() => import('../../components/migrated/ProductsList'));
const ConsultationList = dynamic(() => import('../../components/migrated/ConsultationList'));
const ReportsList = dynamic(() => import('../../components/migrated/ReportsList'));

const pages = {
  about: AboutUs,
  services: ServicesGrid,
  contact: ContactUs,
  terms: TermsConditions,
  privacy: PrivacyPolicy,
  shipping: ShippingDeliveryPolicy,
  cancellation: CancellationRefundPolicy,
  blogs: BlogsList,
  courses: CoursesList,
  webinars: WebinarsList,
  products: ProductsList,
  consultations: ConsultationList,
  reports: ReportsList,
} as const;

export type PublicLegacyPageKey = keyof typeof pages;

export default function PublicLegacyClient({ page }: { page: PublicLegacyPageKey }) {
  const Component = pages[page];
  return <Component />;
}
