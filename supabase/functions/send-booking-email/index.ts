import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://dodushki.github.io",
  "http://localhost:4173",
  "http://127.0.0.1:4173"
]);

function reply(origin: string, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Cache-Control": "no-store",
      "Vary": "Origin",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function escapeHtml(value: unknown) {
  const escapedCharacters: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  };
  return String(value ?? "").replace(/[&<>"']/g, (character) => escapedCharacters[character] || character);
}

function formatDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "UTC"
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin") || "";
  if (!allowedOrigins.has(origin)) return new Response("Origin not allowed", { status: 403 });
  if (request.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
        "Vary": "Origin"
      }
    });
  }
  if (request.method !== "POST") return reply(origin, 405, { error: "Use POST to send a booking update." });

  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return reply(origin, 401, { error: "Sign in to send a booking update." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const emailFrom = Deno.env.get("BOOKING_EMAIL_FROM");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return reply(origin, 503, { error: "The booking email service is not configured." });
  }
  if (!resendKey || !emailFrom) {
    return reply(origin, 503, { error: "Guest email updates need the site owner to configure the mail service." });
  }

  let input: { bookingId?: unknown; eventType?: unknown };
  try {
    input = await request.json();
  } catch {
    return reply(origin, 400, { error: "Send a valid booking update." });
  }
  if (typeof input.bookingId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.bookingId) ||
      typeof input.eventType !== "string" ||
      !["request_received", "confirmed", "rejected", "cancelled", "demo_paid", "host_new_booking", "host_booking_cancelled"].includes(input.eventType)) {
    return reply(origin, 400, { error: "Choose a valid booking update." });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: userResult, error: userError } = await userClient.auth.getUser();
  if (userError || !userResult.user) return reply(origin, 401, { error: "Your session has expired. Sign in again." });

  const { data: booking, error: bookingError } = await userClient
    .from("bookings")
    .select("id, guest_id, host_id, property_id, booking_reference, guest_name, guest_email, guest_phone, offering_name, location, checkin, checkout, nights, guests, rooms_count, price, total, total_price_php, payment_method, payment_reference, special_requests, base_price_php, vat_amount_php, status, payment_status")
    .eq("id", input.bookingId)
    .single();
  if (bookingError || !booking) return reply(origin, 404, { error: "This booking could not be found." });

  const { data: profile } = await userClient.from("profiles").select("role").eq("id", userResult.user.id).maybeSingle();
  const isGuest = booking.guest_id === userResult.user.id;
  const isHost = booking.host_id === userResult.user.id;
  const isAdmin = profile?.role === "admin";
  const eventType = input.eventType;
  const validEvent =
    (eventType === "request_received" && isGuest && booking.status === "pending") ||
    (eventType === "confirmed" && (isHost || isAdmin) && booking.status === "confirmed") ||
    (eventType === "rejected" && (isHost || isAdmin) && booking.status === "rejected") ||
    (eventType === "cancelled" && (isGuest || isHost || isAdmin) && booking.status === "cancelled") ||
    (eventType === "host_new_booking" && isGuest && Boolean(booking.property_id) && booking.status === "pending") ||
    (eventType === "host_booking_cancelled" && isGuest && Boolean(booking.property_id) && booking.status === "cancelled") ||
    (eventType === "demo_paid" && isGuest && booking.status === "confirmed" && booking.payment_status === "demo_paid");
  if (!validEvent) return reply(origin, 403, { error: "You cannot send this update for the current booking status." });
  if (!["host_new_booking", "host_booking_cancelled"].includes(eventType) && !booking.guest_email) {
    return reply(origin, 422, { error: "The guest has no email address on their Gather account." });
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const eventTable = serviceClient.from("booking_email_events");
  const { error: claimError } = await eventTable
    .insert({ booking_id: booking.id, event_type: eventType, delivery_status: "sending" });
  if (claimError?.code === "23505") {
    const { data: existingEvent, error: existingError } = await eventTable
      .select("delivery_status").eq("booking_id", booking.id).eq("event_type", eventType).single();
    if (existingError) {
      console.error("Could not read the booking email event.", existingError.message);
      return reply(origin, 500, { error: "The guest email update could not be checked." });
    }
    if (existingEvent.delivery_status !== "failed") return reply(origin, 200, { sent: false, duplicate: true });
    const { data: retry, error: retryError } = await eventTable
      .update({ delivery_status: "sending" })
      .eq("booking_id", booking.id).eq("event_type", eventType).eq("delivery_status", "failed")
      .select("id").maybeSingle();
    if (retryError) {
      console.error("Could not retry the booking email event.", retryError.message);
      return reply(origin, 500, { error: "The guest email update could not be retried." });
    }
    if (!retry) return reply(origin, 200, { sent: false, duplicate: true });
  } else if (claimError) {
    console.error("Could not register the booking email event.", claimError.message);
    return reply(origin, 500, { error: "The guest email update could not be prepared." });
  }

  const eventCopy: Record<string, { subject: string; message: string }> = {
    request_received: {
      subject: "We received your Gather stay request",
      message: "Your request has been received and is waiting for the property to respond."
    },
    confirmed: {
      subject: "Your Gather stay request was accepted",
      message: "The property accepted your request. Review the details in My trips. Any payment step shown on this demo is simulated and does not transfer money."
    },
    rejected: {
      subject: "An update on your Gather stay request",
      message: "The property could not accept this request. You can explore other available stays on Gather."
    },
    cancelled: {
      subject: "Your Gather stay request was cancelled",
      message: "The booking request is now marked as cancelled in Gather."
    },
    host_new_booking: {
      subject: "A new Gather room booking request",
      message: "A guest submitted a room booking request. Review it in your Gather host dashboard."
    },
    host_booking_cancelled: {
      subject: "A Gather room booking request was cancelled",
      message: "A guest cancelled this room booking request. Its inventory is available again in Gather."
    },
    demo_paid: {
      subject: "Gather demo payment step completed",
      message: "The demo-only GCash step was completed. No real GCash payment was made, and no money was transferred."
    }
  };
  const copy = eventCopy[eventType];
  const isHostNotice = eventType === "host_new_booking" || eventType === "host_booking_cancelled";
  let recipient = booking.guest_email;
  if (isHostNotice) {
    if (!booking.host_id) {
      recipient = "";
    } else {
      const { data: hostUser, error: hostUserError } = await serviceClient.auth.admin.getUserById(booking.host_id);
      if (hostUserError) console.error("Could not look up the booking host email.", hostUserError.message);
      recipient = hostUser?.user?.email || "";
    }
  }
  if (!recipient) {
    await eventTable.update({ delivery_status: "failed" }).eq("booking_id", booking.id).eq("event_type", eventType);
    return reply(origin, 422, { error: "The booking recipient has no email address on their Gather account." });
  }
  const greetingName = isHostNotice ? "Gather host" : booking.guest_name;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#163047"><h1>Gather booking update</h1><p>Hello ${escapeHtml(greetingName)},</p><p>${copy.message}</p><dl><dt>Booking reference</dt><dd>${escapeHtml(booking.booking_reference || booking.id)}</dd><dt>Stay</dt><dd>${escapeHtml(booking.offering_name)} — ${escapeHtml(booking.location)}</dd><dt>Dates</dt><dd>${escapeHtml(formatDate(booking.checkin))} – ${escapeHtml(formatDate(booking.checkout))}</dd><dt>Guests / rooms</dt><dd>${Number(booking.guests)} guests / ${Number(booking.rooms_count || 1)} room(s)</dd><dt>Payment selection</dt><dd>${escapeHtml(booking.payment_method || "Not recorded")}${booking.payment_reference ? ` · ${escapeHtml(booking.payment_reference)}` : ""}</dd><dt>Estimated total</dt><dd>₱${Number(booking.total_price_php || booking.total).toLocaleString("en-PH")}</dd></dl>${isHostNotice ? `<p>Guest: ${escapeHtml(booking.guest_name)} · ${escapeHtml(booking.guest_email)} · ${escapeHtml(booking.guest_phone || "")}</p>` : `<p>Gather requests are not property confirmations unless the property accepts them. Verify final terms directly with the property.</p>`}</div>`;

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `gather-${booking.id}-${eventType}`
      },
      body: JSON.stringify({ from: emailFrom, to: [recipient], subject: copy.subject, html })
    });
    if (!response.ok) {
      const details = await response.text();
      console.error("The mail provider rejected a Gather booking email.", response.status, details.slice(0, 300));
      const { error: updateError } = await eventTable.update({ delivery_status: "failed" })
        .eq("booking_id", booking.id).eq("event_type", eventType);
      if (updateError) console.error("Could not mark the booking email as failed.", updateError.message);
      return reply(origin, 502, { error: "The booking was saved, but the guest email could not be sent." });
    }
    const { error: updateError } = await eventTable.update({ delivery_status: "sent" })
      .eq("booking_id", booking.id).eq("event_type", eventType);
    if (updateError) console.error("The guest email was sent but its delivery status could not be recorded.", updateError.message);
    return reply(origin, 200, { sent: true });
  } catch (error) {
    console.error("Could not reach the booking email provider.", error);
    const { error: updateError } = await eventTable.update({ delivery_status: "failed" })
      .eq("booking_id", booking.id).eq("event_type", eventType);
    if (updateError) console.error("Could not mark the booking email as failed.", updateError.message);
    return reply(origin, 502, { error: "The booking was saved, but the guest email could not be sent." });
  }
});
