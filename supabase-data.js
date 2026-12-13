(function () {
  "use strict";
  const config = window.GATHER_SUPABASE_CONFIG;
  if (!config || !config.url || !config.publishableKey || !window.supabase) {
    throw new Error("Gather’s Supabase configuration or client library is missing.");
  }

  const client = window.supabase.createClient(config.url, config.publishableKey);
  const defaultOfferings = new Map(window.GatherBooking.DEFAULT_OFFERINGS.map((offering) => [offering.id, offering]));
  const previousDefaultImages = new Map(Object.entries(window.GatherBooking.PREVIOUS_DEFAULT_IMAGES));
  const previousDefaultPrices = new Map(Object.entries(window.GatherBooking.PREVIOUS_DEFAULT_PRICES));

  function throwIfError(result) {
    if (result.error) throw new Error(result.error.message || "The shared Gather service returned an error.");
    return result.data;
  }

  function fromProfile(row, isAnonymous) {
    if (!row) return null;
    return {
      id: row.id, name: row.full_name || row.name, email: row.email, phone: row.phone || "",
      avatarUrl: row.avatar_url || "", role: row.role, isAnonymous: Boolean(isAnonymous)
    };
  }

  function fromOffering(row) {
    const image = row.image || "";
    const imageIsLegacy = /^photo-[\w-]+$/.test(image) || previousDefaultImages.get(row.id) === image;
    const defaultOffering = defaultOfferings.get(row.id);
    const priceIsLegacy = !row.owner_id && defaultOffering && Number(row.price) === previousDefaultPrices.get(row.id);
    return {
      id: row.id, ownerId: row.owner_id, name: row.name, category: row.category,
      description: row.description, location: row.location, latitude: row.latitude,
      longitude: row.longitude, price: priceIsLegacy ? defaultOffering.price : row.price, rating: row.rating, reviews: row.reviews,
      guests: row.guests, bedrooms: row.bedrooms, bathrooms: row.bathrooms, icon: row.icon,
      image: imageIsLegacy ? (defaultOffering ? defaultOffering.image : row.image) : row.image,
      badge: row.badge, amenities: row.amenities || [], days: row.days || [],
      minimumNights: row.minimum_nights
    };
  }

  function fromProperty(row) {
    const rooms = (row.rooms || []).filter((room) => room.is_active !== false);
    const reviews = (row.reviews || []).filter((review) => review.is_published && review.is_verified);
    const rating = reviews.length
      ? reviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / reviews.length
      : null;
    return {
      id: row.id,
      legacyOfferingId: row.legacy_offering_id || null,
      hostId: row.host_id,
      name: row.name,
      slug: row.slug,
      description: row.description || "",
      region: row.region,
      province: row.province,
      city: row.city,
      address: row.barangay_address,
      location: `${row.city}, ${row.province}, Philippines`,
      latitude: row.latitude,
      longitude: row.longitude,
      starRating: row.star_rating,
      type: row.property_type,
      amenities: Array.isArray(row.amenities) ? row.amenities : [],
      paymentMethods: Array.isArray(row.payment_methods) ? row.payment_methods : ["gcash", "maya", "card", "pay_at_property"],
      images: Array.isArray(row.images) ? row.images : [],
      checkInTime: row.check_in_time,
      checkOutTime: row.check_out_time,
      cancellationPolicy: row.cancellation_policy,
      freeCancellation: Boolean(row.free_cancellation),
      isSample: Boolean(row.is_sample),
      rooms,
      reviews,
      rating,
      reviewCount: reviews.length,
      active: row.is_active !== false
    };
  }

  function propertyToOffering(property) {
    const activeRooms = property.rooms.filter((room) => room.is_active !== false);
    const startingRoom = activeRooms.reduce((lowest, room) =>
      !lowest || Number(room.price_per_night_php) < Number(lowest.price_per_night_php) ? room : lowest, null);
    const price = startingRoom ? Number(startingRoom.price_per_night_php) : 0;
    const guests = activeRooms.length
      ? Math.min(40, activeRooms.reduce((total, room) =>
        total + (Number(room.max_adults) + Number(room.max_children)) * Number(room.total_inventory || 1), 0))
      : 1;
    const roomAmenities = activeRooms.flatMap((room) => Array.isArray(room.amenities) ? room.amenities : []);
    return {
      id: property.legacyOfferingId || property.id,
      ownerId: property.hostId,
      propertyId: property.id,
      legacyOfferingId: property.legacyOfferingId,
      isHotelProperty: true,
      property,
      name: property.name,
      category: property.type,
      description: property.description,
      location: property.location,
      latitude: property.latitude,
      longitude: property.longitude,
      price,
      rating: property.rating,
      reviews: property.reviewCount,
      originalPricePhp: startingRoom && startingRoom.original_price_php,
      guests,
      bedrooms: 1,
      bathrooms: 1,
      icon: "⌂",
      image: property.images[0] || (activeRooms[0] && activeRooms[0].images && activeRooms[0].images[0]) || "",
      badge: property.isSample ? "Sample listing" : property.type,
      paymentMethods: property.paymentMethods,
      amenities: Array.from(new Set([...(property.amenities || []), ...roomAmenities])),
      days: [0, 1, 2, 3, 4, 5, 6],
      minimumNights: 1
    };
  }

  function fromBooking(row) {
    return {
      id: row.id, reference: row.booking_reference || row.id, offeringId: row.offering_id || row.property_id,
      propertyId: row.property_id, roomId: row.room_id, offeringName: row.offering_name,
      category: row.category, location: row.location, image: row.image, checkin: row.checkin,
      checkout: row.checkout, nights: row.nights, guests: row.guests, price: row.price,
      guestsCount: row.guests_count || row.guests, roomsCount: row.rooms_count || 1,
      total: row.total, accountId: row.guest_id, hostId: row.host_id, name: row.guest_name,
      email: row.guest_email, notes: row.notes, status: row.status,
      paymentStatus: row.payment_status || "unpaid", paymentMethod: row.payment_method,
      paymentReference: row.payment_reference, guestPhone: row.guest_phone, createdAt: row.created_at,
      specialRequests: row.special_requests, basePrice: row.base_price_php,
      vat: row.vat_amount_php || 0, discount: row.discount_amount_php || 0,
      totalPrice: row.total_price_php || row.total, createdAt: row.created_at
    };
  }

  function toOffering(offering) {
    return {
      id: offering.id,
      owner_id: offering.ownerId,
      name: offering.name,
      category: offering.category,
      description: offering.description,
      location: offering.location,
      latitude: offering.latitude,
      longitude: offering.longitude,
      price: offering.price,
      rating: offering.rating,
      reviews: offering.reviews,
      guests: offering.guests,
      bedrooms: offering.bedrooms,
      bathrooms: offering.bathrooms,
      icon: offering.icon,
      image: offering.image,
      badge: offering.badge,
      amenities: offering.amenities,
      days: offering.days,
      minimum_nights: offering.minimumNights
    };
  }

  async function getProfile(userId, isAnonymous) {
    let result = await client.from("profiles").select("id,name,full_name,email,phone,avatar_url,role").eq("id", userId).single();
    const message = result.error && result.error.message || "";
    const missingOptionalField = ["full_name", "phone", "avatar_url"].some((field) =>
      message.includes(`profiles.${field}`) && /does not exist|schema cache/i.test(message)
    );
    if (missingOptionalField) {
      result = await client.from("profiles").select("id,name,email,role").eq("id", userId).single();
    }
    return fromProfile(throwIfError(result), isAnonymous);
  }

  async function loadHotelProperties() {
    const result = await client.from("properties")
      .select("*,rooms(*),reviews(*)")
      .eq("is_active", true)
      .order("name", { ascending: true });
    if (result.error) {
      if (["42P01", "PGRST205"].includes(result.error.code)) {
        console.warn("Hotel inventory is not installed. Run supabase/schema.sql to enable room booking.");
        return { properties: [], available: false };
      }
      throw new Error(result.error.message || "Gather hotel inventory could not be loaded.");
    }
    return { properties: (result.data || []).map(fromProperty), available: true };
  }

  async function loadWishlists(userId) {
    const result = await client.from("wishlists").select("property_id").eq("user_id", userId);
    if (result.error) {
      if (["42P01", "PGRST205"].includes(result.error.code)) {
        console.warn("Hotel wishlists are not installed. Run supabase/schema.sql to enable saved hotel stays.");
        return [];
      }
      throw new Error(result.error.message || "Gather saved stays could not be loaded.");
    }
    return result.data || [];
  }

  async function loadData(user) {
    const offeringsPromise = client.from("offerings").select("*").order("created_at", { ascending: true });
    const hotelPropertiesPromise = loadHotelProperties();
    const results = await Promise.all(user
      ? [
        offeringsPromise,
        client.from("bookings").select("*").order("checkin", { ascending: true }),
        client.from("favorites").select("offering_id").eq("user_id", user.id),
        client.rpc("get_unavailable_dates"),
        hotelPropertiesPromise,
        loadWishlists(user.id)
      ]
      : [
        offeringsPromise, Promise.resolve(null), Promise.resolve(null), client.rpc("get_unavailable_dates"),
        hotelPropertiesPromise, Promise.resolve(null)
      ]);
    const propertiesResult = results[4];
    const properties = propertiesResult.properties;
    const legacyOfferings = throwIfError(results[0]).map(fromOffering);
    const linkedOfferingIds = new Set(properties.map((property) => property.legacyOfferingId).filter(Boolean));
    const propertyOfferingIds = new Map(properties.map((property) => [property.id, property.legacyOfferingId || property.id]));
    const offerings = legacyOfferings.filter((offering) => !linkedOfferingIds.has(offering.id))
      .concat(properties.map((property) => {
        const hotelOffering = propertyToOffering(property);
        const legacyOffering = property.legacyOfferingId && legacyOfferings.find((offering) => offering.id === property.legacyOfferingId);
        return legacyOffering
          ? {
            ...legacyOffering,
            ...hotelOffering,
            id: legacyOffering.id,
            name: property.name,
            price: hotelOffering.price || legacyOffering.price,
            guests: hotelOffering.guests > 1 ? hotelOffering.guests : legacyOffering.guests,
            image: property.images[0] || legacyOffering.image,
            ownerId: property.hostId || legacyOffering.ownerId
          }
          : hotelOffering;
      }));
    const bookings = user ? throwIfError(results[1]).map(fromBooking).map((booking) => ({
      ...booking,
      offeringId: propertyOfferingIds.get(booking.propertyId) || booking.offeringId
    })) : [];
    const favorites = user
      ? throwIfError(results[2]).map((row) => row.offering_id)
        .concat(results[5].map((row) => propertyOfferingIds.get(row.property_id) || row.property_id))
      : [];
    const unavailableDates = throwIfError(results[3]).map((row) => ({
      offeringId: row.offering_id, checkin: row.checkin, checkout: row.checkout, status: "confirmed"
    }));
    return { offerings, properties, bookings, favorites, unavailableDates, hotelSchemaAvailable: propertiesResult.available };
  }

  async function chatAssistant({ messages, listings, onToken }) {
    const result = throwIfError(await client.auth.getSession());
    const accessToken = result && result.session && result.session.access_token;
    if (!accessToken) throw new Error("Continue as a Gather guest or sign in before chatting with the AI assistant.");

    const response = await fetch(`${config.url}/functions/v1/gather-chat`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "apikey": config.publishableKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ messages, listings })
    });
    if (!response.ok) {
      let message = "Gather’s AI assistant couldn’t reply just now. Please try again.";
      try {
        const body = await response.json();
        if (body && typeof body.error === "string") message = body.error;
      } catch (error) {
        console.error("Gather’s AI service returned an unreadable error response.", error);
      }
      throw new Error(message);
    }

    if (!response.body) throw new Error("Gather’s AI service returned an empty response.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let completeReply = "";
    function consume(event) {
      const line = event.split(/\r?\n/).find((item) => item.startsWith("data:"));
      if (!line) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") return;
      let chunk;
      try {
        chunk = JSON.parse(payload);
      } catch (error) {
        throw new Error("Gather’s AI service returned an invalid chat response.");
      }
      if (chunk.error) throw new Error(String(chunk.error));
      const token = chunk.choices && chunk.choices[0] && chunk.choices[0].delta && chunk.choices[0].delta.content;
      if (typeof token === "string" && token) {
        completeReply += token;
        if (typeof onToken === "function") onToken(token);
      }
    }
    while (true) {
      const part = await reader.read();
      buffer += decoder.decode(part.value || new Uint8Array(), { stream: !part.done });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || "";
      events.forEach(consume);
      if (part.done) break;
    }
    if (buffer.trim()) consume(buffer);
    if (!completeReply.trim()) throw new Error("Gather’s AI assistant returned an empty reply.");
    return completeReply;
  }

  async function signUp({ name, email, password, role }) {
    const fullName = window.GatherBooking.validateGuestName(name);
    const result = await client.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: { name: fullName, role },
        emailRedirectTo: new URL(window.location.pathname, window.location.origin).href
      }
    });
    const data = throwIfError(result);
    return {
      profile: data.session && data.user ? await getProfile(data.user.id, data.user.is_anonymous) : null,
      needsEmailConfirmation: !data.session
    };
  }

  async function signIn({ email, password }) {
    const result = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    const data = throwIfError(result);
    return getProfile(data.user.id, data.user.is_anonymous);
  }

  async function signInAnonymously(name, role) {
    const guestName = window.GatherBooking.validateGuestName(name);
    const accountRole = role === "host" ? "host" : "guest";
    const result = await client.auth.signInAnonymously({
      options: { data: { name: guestName, role: accountRole } }
    });
    const data = throwIfError(result);
    if (!data.user) throw new Error("Gather could not start a guest session.");
    return getProfile(data.user.id, true);
  }

  async function signOut() {
    throwIfError(await client.auth.signOut());
  }

  async function getCurrentProfile() {
    const session = throwIfError(await client.auth.getSession()).session;
    return session ? getProfile(session.user.id, session.user.is_anonymous) : null;
  }

  async function updateCurrentProfile(fullName, phone) {
    const validName = window.GatherBooking.validateGuestName(fullName);
    const result = await client.rpc("update_gather_profile", {
      p_full_name: validName,
      p_phone: String(phone || "").trim()
    });
    const profile = throwIfError(result);
    const user = throwIfError(await client.auth.getUser()).user;
    return fromProfile(profile, Boolean(user && user.is_anonymous));
  }

  async function enableHostAccount() {
    const result = await client.rpc("enable_gather_host_account");
    const profile = throwIfError(result);
    const user = throwIfError(await client.auth.getUser()).user;
    return fromProfile(profile, Boolean(user && user.is_anonymous));
  }

  function onAuthStateChange(callback) {
    return client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") callback(null);
      else if (session && ["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) {
        window.setTimeout(() => getProfile(session.user.id, session.user.is_anonymous).then(callback).catch((error) => {
          console.error("Could not load the signed-in Gather profile.", error);
        }), 0);
      }
    }).data.subscription;
  }

  function onBookingUpdates(userId, role, callback) {
    let changes = client.channel(`gather-bookings-${userId}`);
    const filter = role === "admin" ? undefined : {
      column: role === "host" ? "host_id" : "guest_id",
      value: userId
    };
    changes = changes.on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "bookings",
      ...(filter ? { filter: `${filter.column}=eq.${filter.value}` } : {})
    }, (payload) => {
      if (payload.new && payload.new.id) callback(fromBooking(payload.new), payload.eventType);
    });
    return changes.subscribe((status) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.error("Gather could not subscribe to live booking updates.", status);
      }
    });
  }

  async function createBooking({
    offeringId, checkin, checkout, guests, notes,
    guestPhone, paymentMethod, paymentReference, promoCode
  }) {
    const result = await client.rpc("create_booking", {
      p_offering_id: offeringId,
      p_checkin: checkin,
      p_checkout: checkout,
      p_guests: Number(guests),
      p_notes: (notes || "").trim(),
      p_guest_phone: guestPhone || null,
      p_payment_method: paymentMethod || "pay_at_property",
      p_payment_reference: paymentReference || null,
      p_promo_code: promoCode || null
    });
    return fromBooking(throwIfError(result));
  }

  async function checkRoomAvailability(roomId, checkin, checkout, rooms) {
    const result = await client.rpc("check_room_availability", {
      p_room_id: roomId,
      p_check_in: checkin,
      p_check_out: checkout,
      p_requested_rooms: Number(rooms || 1)
    });
    return Boolean(throwIfError(result));
  }

  async function getRoomAvailability(roomId, checkin, checkout) {
    const result = await client.rpc("get_room_availability", {
      p_room_id: roomId,
      p_check_in: checkin,
      p_check_out: checkout
    });
    return Number(throwIfError(result));
  }

  async function getPropertyAvailability(checkin, checkout) {
    const result = await client.rpc("get_property_availability", {
      p_check_in: checkin,
      p_check_out: checkout
    });
    return throwIfError(result).map((row) => ({
      propertyId: row.property_id,
      availableRooms: Number(row.available_rooms)
    }));
  }

  async function createPropertyBooking(details) {
    const result = await client.rpc("create_property_booking", {
      p_room_id: details.roomId,
      p_check_in: details.checkin,
      p_check_out: details.checkout,
      p_guests_count: Number(details.guests),
      p_rooms_count: Number(details.rooms || 1),
      p_guest_name: details.guestName,
      p_guest_phone: details.guestPhone,
      p_special_requests: details.specialRequests || "",
      p_payment_method: details.paymentMethod,
      p_payment_reference: details.paymentReference || null,
      p_include_vat: Boolean(details.includeVat),
      p_promo_code: details.promoCode || null
    });
    return fromBooking(throwIfError(result));
  }

  async function cancelBooking(bookingId) {
    const result = await client.rpc("cancel_booking", { p_booking_id: bookingId });
    return fromBooking(throwIfError(result));
  }

  async function updateBookingStatus(bookingId, status) {
    const result = await client.rpc("update_booking_status", {
      p_booking_id: bookingId,
      p_status: status
    });
    return fromBooking(throwIfError(result));
  }

  async function updatePropertyBookingStatus(bookingId, status) {
    const result = await client.rpc("update_property_booking_status", {
      p_booking_id: bookingId,
      p_status: status
    });
    return fromBooking(throwIfError(result));
  }

  async function simulateGcashPayment(bookingId) {
    const result = await client.rpc("simulate_gcash_payment", { p_booking_id: bookingId });
    return fromBooking(throwIfError(result));
  }

  async function sendBookingUpdate(bookingId, eventType) {
    const sessionResult = throwIfError(await client.auth.getSession());
    const accessToken = sessionResult && sessionResult.session && sessionResult.session.access_token;
    if (!accessToken) throw new Error("Sign in to send a booking update.");
    const response = await fetch(`${config.url}/functions/v1/send-booking-email`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "apikey": config.publishableKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ bookingId, eventType })
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("The booking email service returned an unreadable response.");
    }
    if (!response.ok) throw new Error(result.error || "The guest email update could not be sent.");
    return result;
  }

  async function updateBookingAdmin(booking) {
    const result = await client.rpc("update_booking_admin", {
      p_booking_id: booking.bookingId,
      p_offering_id: booking.offeringId,
      p_checkin: booking.checkin,
      p_checkout: booking.checkout,
      p_guests: Number(booking.guests),
      p_price: Number(booking.price),
      p_status: booking.status,
      p_guest_name: booking.guestName,
      p_guest_email: booking.guestEmail || null,
      p_notes: booking.notes || ""
    });
    return fromBooking(throwIfError(result));
  }

  async function saveOffering(offering) {
    const result = await client.from("offerings").upsert(toOffering(offering)).select("*").single();
    return fromOffering(throwIfError(result));
  }

  async function uploadListingImage(file, userId, offeringId) {
    const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const extension = extensions[file.type];
    if (!extension || file.size > 5 * 1024 * 1024) {
      throw new Error("Choose a JPG, PNG, or WebP image smaller than 5 MB.");
    }
    const safeOfferingId = String(offeringId).replace(/[^a-zA-Z0-9_-]/g, "_");
    const path = `${userId}/${safeOfferingId}/${window.crypto.randomUUID()}.${extension}`;
    const result = await client.storage.from("listing-photos").upload(path, file, {
      cacheControl: "3600", contentType: file.type, upsert: false
    });
    throwIfError(result);
    const { data } = client.storage.from("listing-photos").getPublicUrl(path);
    return { path, url: data.publicUrl };
  }

  async function uploadPropertyImage(file, userId, propertyId) {
    const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const extension = extensions[file.type];
    if (!extension || file.size > 5 * 1024 * 1024) {
      throw new Error("Choose a JPG, PNG, or WebP image smaller than 5 MB.");
    }
    const safePropertyId = String(propertyId || "draft").replace(/[^a-zA-Z0-9_-]/g, "_");
    const path = `${userId}/${safePropertyId}/${window.crypto.randomUUID()}.${extension}`;
    const result = await client.storage.from("property-images").upload(path, file, {
      cacheControl: "3600", contentType: file.type, upsert: false
    });
    throwIfError(result);
    const { data } = client.storage.from("property-images").getPublicUrl(path);
    return { path, url: data.publicUrl };
  }

  async function saveProperty(property) {
    const result = await client.from("properties").upsert(property).select("*").single();
    return throwIfError(result);
  }

  async function saveRoom(room) {
    const result = await client.from("rooms").upsert(room).select("*").single();
    return throwIfError(result);
  }

  async function createReview(review) {
    const result = await client.from("reviews").insert({
      booking_id: review.bookingId,
      property_id: review.propertyId,
      user_id: review.userId,
      reviewer_name: review.reviewerName,
      rating: review.rating,
      cleanliness_score: review.cleanliness,
      location_score: review.location,
      value_score: review.value,
      service_score: review.service,
      comment: review.comment,
      is_verified: true,
      is_published: false
    }).select("*").single();
    return throwIfError(result);
  }

  async function deleteListingImage(path) {
    throwIfError(await client.storage.from("listing-photos").remove([path]));
  }

  async function deleteOffering(offeringId) {
    return throwIfError(await client.rpc("delete_offering", { p_offering_id: offeringId }));
  }

  async function deleteProperty(propertyId) {
    return throwIfError(await client.rpc("delete_property_listing", { p_property_id: propertyId }));
  }

  async function setFavorite(userId, offeringId, active) {
    const query = active
      ? client.from("favorites").insert({ user_id: userId, offering_id: offeringId })
      : client.from("favorites").delete().eq("user_id", userId).eq("offering_id", offeringId);
    throwIfError(await query);
  }

  async function setWishlist(userId, propertyId, active) {
    const query = active
      ? client.from("wishlists").insert({ user_id: userId, property_id: propertyId })
      : client.from("wishlists").delete().eq("user_id", userId).eq("property_id", propertyId);
    throwIfError(await query);
  }

  window.GatherSupabase = Object.freeze({
    client, getCurrentProfile, updateCurrentProfile, enableHostAccount, loadData, chatAssistant, signUp, signIn, signInAnonymously, signOut, onAuthStateChange,
    createBooking, checkRoomAvailability, getRoomAvailability, getPropertyAvailability, createPropertyBooking, cancelBooking, updateBookingStatus,
    updatePropertyBookingStatus, simulateGcashPayment, sendBookingUpdate, updateBookingAdmin,
    onBookingUpdates,
    saveOffering, saveProperty, saveRoom, createReview, uploadListingImage, uploadPropertyImage, deleteListingImage,
    deleteOffering, deleteProperty, setFavorite, setWishlist
  });
})();
