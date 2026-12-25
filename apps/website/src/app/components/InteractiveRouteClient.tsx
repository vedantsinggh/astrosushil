'use client';

import dynamic from 'next/dynamic';

const LoginPage = dynamic(() => import('../../components/migrated/LoginPage'));
const SignupPage = dynamic(() => import('../../components/migrated/SignupPage'));
const CartPage = dynamic(() => import('../../components/migrated/CartPage'));
const CheckoutPage = dynamic(() => import('../../components/migrated/CheckoutPage'));
const ThankYouPage = dynamic(() => import('../../components/ThankYouPage'));
const OrderSuccessPage = dynamic(() => import('../../components/Ordersuccesspage'));
const KundliPage = dynamic(() => import('../../components/migrated/KundliPage'));
const KundliReport = dynamic(() => import('../../components/migrated/KundliReport'));
const HoroscopePDF = dynamic(() => import('../../components/migrated/HoroscopePDF'));

type Props = {
  type?:
    | 'login'
    | 'register'
    | 'cart'
    | 'checkout'
    | 'thankYou'
    | 'consultationThankYou'
    | 'reportThankYou'
    | 'orderSuccess'
    | 'kundli'
    | 'kundliReport'
    | 'dailyHoroscope';
};

export default function InteractiveRouteClient({ type = 'login' }: Props) {
  const pages = {
    login: () => <LoginPage />,
    register: () => <SignupPage />,
    cart: () => <CartPage />,
    checkout: () => <CheckoutPage />,
    thankYou: () => <ThankYouPage type="contact" />,
    consultationThankYou: () => <ThankYouPage type="consultation" />,
    reportThankYou: () => <ThankYouPage type="report" />,
    orderSuccess: () => <OrderSuccessPage />,
    kundli: () => <KundliPage />,
    kundliReport: () => <KundliReport />,
    dailyHoroscope: () => <HoroscopePDF />,
  };
  const Component = pages[type];
  return <Component />;
}
