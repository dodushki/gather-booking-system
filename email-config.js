// Public EmailJS browser identifiers only.
// Never place an EmailJS private key or email-account password in this file.
// Voucher variables: {{guest_name}}, {{booking_reference}}, {{property_name}},
// {{property_address}}, {{room_name}}, {{check_in}}, {{check_out}},
// {{guests_count}}, {{payment_method}}, {{total_price}}.
// Cancellation templates can also use {{guest_email}}, {{guest_phone}},
// {{special_requests}}, {{payment_reference}}, and {{event_type}}.
const emailBuildEnv = typeof process !== "undefined" && process.env ? process.env : {};
window.GATHER_EMAIL_CONFIG = Object.freeze({
  serviceId: emailBuildEnv.NEXT_PUBLIC_EMAILJS_SERVICE_ID || emailBuildEnv.VITE_EMAILJS_SERVICE_ID || "service_xqt6eza",
  templateId: emailBuildEnv.NEXT_PUBLIC_EMAILJS_TEMPLATE_ID || emailBuildEnv.VITE_EMAILJS_TEMPLATE_ID || "template_7erkc2r",
  guestTemplateId: emailBuildEnv.NEXT_PUBLIC_EMAILJS_GUEST_TEMPLATE_ID || emailBuildEnv.VITE_EMAILJS_GUEST_TEMPLATE_ID || "template_7erkc2r",
  cancellationTemplateId: emailBuildEnv.NEXT_PUBLIC_EMAILJS_CANCELLATION_TEMPLATE_ID || emailBuildEnv.VITE_EMAILJS_CANCELLATION_TEMPLATE_ID || "template_lex8hcq",
  publicKey: emailBuildEnv.NEXT_PUBLIC_EMAILJS_PUBLIC_KEY || emailBuildEnv.VITE_EMAILJS_PUBLIC_KEY || "ojBi2w2qp2sK8uG5s"
});

(function () {
  "use strict";
  const endpoint = "https://api.emailjs.com/api/v1.0/email/send";

  function isConfigured() {
    const config = window.GATHER_EMAIL_CONFIG || {};
    return Boolean(config.serviceId && config.templateId && config.publicKey);
  }

  function isTemplateConfigured(templateId) {
    const config = window.GATHER_EMAIL_CONFIG || {};
    return Boolean(config.serviceId && templateId && config.publicKey);
  }

  function isCancellationConfigured() {
    const config = window.GATHER_EMAIL_CONFIG || {};
    return isTemplateConfigured(config.cancellationTemplateId || config.guestTemplateId || config.templateId);
  }

  function formatDate(value) {
    const [year, month, day] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric" })
      .format(new Date(year, month - 1, day));
  }

  function formatMoney(value) {
    return new Intl.NumberFormat("en-PH", {
      style: "currency", currency: "PHP", maximumFractionDigits: 0
    }).format(Number(value) || 0);
  }

  async function sendBookingNotification(booking) {
    if (!isConfigured()) return false;
    const config = window.GATHER_EMAIL_CONFIG;
    return sendTemplate(config.templateId, {
      booking_id: booking.id,
      guest_name: booking.name,
      guest_email: booking.email,
      property_name: booking.offeringName,
      property_location: booking.location,
      check_in: formatDate(booking.checkin),
      check_out: formatDate(booking.checkout),
      nights: booking.nights,
      guests: booking.guests,
      price_per_night: formatMoney(booking.price),
      total: formatMoney(booking.total),
      guest_notes: booking.notes || "No notes"
    });
  }

  async function sendTemplate(templateId, templateParams) {
    const config = window.GATHER_EMAIL_CONFIG || {};
    if (!isTemplateConfigured(templateId)) return false;
    if (window.emailjs && typeof window.emailjs.send === "function") {
      await window.emailjs.send(config.serviceId, templateId, templateParams, { publicKey: config.publicKey });
      return true;
    }
    const response = await window.fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: config.serviceId,
        template_id: templateId,
        user_id: config.publicKey,
        template_params: templateParams
      })
    });
    if (!response.ok) {
      const details = await response.text();
      throw new Error(`EmailJS request failed (${response.status}): ${details}`);
    }
    return true;
  }

  function voucherParams(booking, eventType) {
    return {
      guest_name: booking.name || "",
      guest_email: booking.email || "",
      guest_phone: booking.guestPhone || "",
      booking_reference: booking.reference || booking.id || "",
      property_name: booking.offeringName || "",
      property_address: booking.propertyAddress || booking.location || "",
      room_name: booking.roomName || "",
      check_in: formatDate(booking.checkin),
      check_out: formatDate(booking.checkout),
      guests_count: booking.guestsCount || booking.guests || "",
      payment_method: booking.paymentMethod || "",
      payment_reference: booking.paymentReference || "",
      total_price: formatMoney(booking.totalPrice || booking.total),
      special_requests: booking.specialRequests || booking.notes || "",
      event_type: eventType || "booking_request"
    };
  }

  async function sendGuestVoucher(booking) {
    const config = window.GATHER_EMAIL_CONFIG || {};
    return sendTemplate(config.guestTemplateId || config.templateId, voucherParams(booking, "booking_request"));
  }

  async function sendCancellationNotice(booking) {
    const config = window.GATHER_EMAIL_CONFIG || {};
    return sendTemplate(config.cancellationTemplateId || config.guestTemplateId || config.templateId, voucherParams(booking, "cancelled"));
  }

  window.GatherEmailNotifications = Object.freeze({
    isConfigured, isCancellationConfigured, sendBookingNotification, sendGuestVoucher, sendCancellationNotice
  });
})();
