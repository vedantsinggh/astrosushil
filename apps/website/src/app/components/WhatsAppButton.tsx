export default function WhatsAppButton() {
  return (
    <a
      href="https://api.whatsapp.com/send/?phone=919217409443&text=Namaste+Astro+Sushil+Ji&type=phone_number&app_absent=0"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat on WhatsApp"
      className="fixed bottom-6 right-6 z-50 h-12 w-12 rounded-full shadow-lg transition-transform hover:scale-110"
    >
      <picture>
        <source media="(max-width: 768px)" srcSet="/logo/whatsapp-logo-56x56.webp" />
        <img
          src="/logo/whatsapp-logo.webp"
          alt="WhatsApp"
          width={56}
          height={56}
          className="h-full w-full object-contain"
        />
      </picture>
    </a>
  );
}
