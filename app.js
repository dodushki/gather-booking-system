(function () {
  "use strict";
  const themeStorageKey = "gather-theme";
  let savedThemePreference = null;
  try {
    const storedTheme = window.localStorage.getItem(themeStorageKey);
    if (storedTheme === "light" || storedTheme === "dark") savedThemePreference = storedTheme;
  } catch (error) {
    console.warn("Could not read the saved Gather theme preference.", error);
  }
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const toggle = document.getElementById("theme-toggle");
    const nextTheme = theme === "dark" ? "light" : "dark";
    if (toggle) {
      toggle.setAttribute("aria-label", `Switch to ${nextTheme} mode`);
      toggle.setAttribute("title", `Switch to ${nextTheme} mode`);
      toggle.setAttribute("aria-pressed", String(theme === "dark"));
    }
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === "dark" ? "#0f172a" : "#f5f1e7";
  }
  applyTheme(savedThemePreference || "dark");
  const Booking = window.GatherBooking;
  const GatherData = window.GatherSupabase;
  const state = Booking.createInitialState();
  state.unavailableDates = [];
  let scrollBackgroundFrame = null;
  let currentUser = null;
  let sharedServiceError = null;
  let bookingUpdatesChannel = null;
  let bookingUpdatesIdentity = null;
  const $ = (selector, scope) => (scope || document).querySelector(selector);
  const $$ = (selector, scope) => Array.from((scope || document).querySelectorAll(selector));
  function updateScrollBackground() {
    if (scrollBackgroundFrame !== null) return;
    scrollBackgroundFrame = window.requestAnimationFrame(() => {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const progress = maxScroll > 0 ? Math.min(window.scrollY / maxScroll, 1) : 0;
      document.documentElement.style.setProperty("--scroll-tint", `${Math.round(progress * 75)}%`);
      scrollBackgroundFrame = null;
    });
  }
  window.addEventListener("scroll", updateScrollBackground, { passive: true });
  window.addEventListener("resize", updateScrollBackground);
  updateScrollBackground();
  const today = Booking.toDateString(new Date());
  const minDate = Booking.addDays(today, 1);
  let activeTab = "home";
  let selectedOfferingId = null;
  let selectedCategory = "All stays";
  let savedOnly = false;
  let selectedRegion = "";
  const selectedAmenities = new Set();
  const selectedPaymentMethods = new Set();
  const propertyAvailability = new Map();
  let hotelSchemaAvailable = false;
  let availabilitySearchKey = "";
  let availabilityRequestId = 0;
  let availabilityErrorSearchKey = "";
  let bookingFilter = "upcoming";
  let bookingReferenceSearch = "";
  let adminBookingFilter = "all";
  let adminBookingSearch = "";
  let adminPropertySearch = "";
  let adminPropertyType = "all";
  let adminPropertyPage = 1;
  let adminActiveTab = "bookings";
  let voucherBookingId = null;
  let lightboxImages = [];
  let lightboxIndex = 0;
  let selectedHotelRoomId = null;
  let searchTerm = "";
  let sortMode = "recommended";
  let resultsViewMode = "list";
  let maxPrice = 50000;
  let minRating = 0;
  let searchCheckin = minDate;
  let searchCheckout = Booking.addDays(minDate, 4);
  let searchAdults = 2;
  let searchChildren = 0;
  let searchRooms = 1;
  let searchGuests = 2;
  const initialSearchParams = new URLSearchParams(window.location.search);
  const initialCheckin = initialSearchParams.get("checkIn") || initialSearchParams.get("checkin");
  const initialCheckout = initialSearchParams.get("checkOut") || initialSearchParams.get("checkout");
  const initialGuests = Number(initialSearchParams.get("guests"));
  if (initialCheckin && Booking.parseDate(initialCheckin) && initialCheckin >= minDate) {
    searchCheckin = initialCheckin;
    searchCheckout = Booking.addDays(searchCheckin, 4);
  }
  if (initialCheckout && Booking.parseDate(initialCheckout) && initialCheckout > searchCheckin) {
    searchCheckout = initialCheckout;
  }
  if (Number.isInteger(initialGuests) && initialGuests >= 1 && initialGuests <= 20) searchAdults = initialGuests;
  const initialAdults = Number(initialSearchParams.get("adults"));
  const initialChildren = Number(initialSearchParams.get("children"));
  const initialRooms = Number(initialSearchParams.get("rooms"));
  if (Number.isInteger(initialAdults) && initialAdults >= 1 && initialAdults <= 20 &&
      Number.isInteger(initialChildren) && initialChildren >= 0 && initialAdults + initialChildren <= 20) {
    searchAdults = initialAdults;
    searchChildren = initialChildren;
  }
  if (Number.isInteger(initialRooms) && initialRooms >= 1 && initialRooms <= 8) searchRooms = initialRooms;
  searchGuests = searchAdults + searchChildren;
  searchTerm = (initialSearchParams.get("destination") || initialSearchParams.get("city") || "").trim().slice(0, 100);
  const recentlyViewedStorageKey = "gather-recently-viewed-properties";
  let recentlyViewedIds = [];
  try {
    const storedRecentlyViewed = JSON.parse(window.localStorage.getItem(recentlyViewedStorageKey) || "[]");
    if (Array.isArray(storedRecentlyViewed)) {
      recentlyViewedIds = storedRecentlyViewed.filter((id) => typeof id === "string").slice(0, 4);
    }
  } catch (error) {
    console.warn("Could not read recently viewed Gather stays.", error);
  }
  const initialCalendarDate = Booking.parseDate(searchCheckin);
  let calendarMonth = new Date(initialCalendarDate.getFullYear(), initialCalendarDate.getMonth(), 1);
  let draftCheckin = "";
  let draftCheckout = "";
  let selectingCheckout = false;
  let activeOfferingId = null;
  let pendingHotelRoomId = null;
  let editingOfferingId = null;
  let authIntent = null;
  let hostActivationPending = false;
  let pendingConfirmation = null;
  let confirmationPreviousFocus = null;
  let toastTimer;
  let stayMap = null;
  let propertyDetailMap = null;
  let propertyPickerMap = null;
  let propertyPickerMarker = null;
  let listingImagePreviewUrl = null;
  let countryBoundary = null;
  let mapPopupCloseTimer = null;
  let scrollRevealObserver = null;
  let mappedMapOfferings = [];
  let mapFocusSearchKey = null;
  const stayMarkers = new Map();
  const philippinesBounds = [[4, 115], [22, 128]];
  const mapDestinationCenters = [
    { terms: ["boracay", "malay"], center: [11.9674, 121.9248] },
    { terms: ["el nido"], center: [11.1949, 119.4076] },
    { terms: ["coron"], center: [11.9986, 120.2043] },
    { terms: ["cebu"], center: [10.3157, 123.8854] },
    { terms: ["bohol", "panglao"], center: [9.5908, 123.7524] },
    { terms: ["siargao", "general luna"], center: [9.7842, 126.1570] },
    { terms: ["baguio"], center: [16.4023, 120.5960] },
    { terms: ["tagaytay"], center: [14.1153, 120.9621] },
    { terms: ["la union", "san juan"], center: [16.6683, 120.3378] },
    { terms: ["lucena", "quezon"], center: [13.9411, 121.6234] },
    { terms: ["manila", "metro manila", "makati", "taguig"], center: [14.5995, 120.9842] }
  ];
  const elements = {
    appShell: $("#app-shell"), welcomeGate: $("#welcome-gate"),
    grid: $("#offering-grid"), categories: $("#category-filters"),
    bookingList: $("#booking-list"), manageOfferings: $("#manage-offerings"),
    modal: $("#booking-modal"), modalContent: $("#modal-content"), toast: $("#toast")
  };
  let welcomeAcknowledged = false;
  try {
    welcomeAcknowledged = window.localStorage.getItem("gather_welcome_acknowledged") === "true";
  } catch (_) {}
  if (welcomeAcknowledged || window.sessionStorage.getItem("gather-booking-disclaimer-accepted") === "true") {
    elements.welcomeGate.classList.add("hidden");
  }

  function syncWelcomeChecklist() {
    const rows = $$(".welcome-check-row .welcome-check-input");
    const master = $("#welcome-acknowledge-all");
    const button = $("#welcome-dismiss");
    const checkedCount = rows.filter((input) => input.checked).length;
    master.checked = checkedCount === rows.length;
    master.indeterminate = checkedCount > 0 && checkedCount < rows.length;
    master.setAttribute("aria-checked", master.checked ? "true" : "mixed");
    button.disabled = checkedCount !== rows.length;
  }
  function occupancyMarkup(prefix) {
    return `<span class="field-label">OCCUPANCY</span>
      <button class="occupancy-trigger" type="button" data-occupancy-toggle="${prefix}" aria-expanded="false" aria-controls="occupancy-popover-${prefix}">
        <svg class="occupancy-icon" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.2"></circle><path d="M5 21v-2a7 7 0 0 1 14 0v2"></path></svg>
        <span class="occupancy-summary" data-occupancy-summary></span><span class="occupancy-chevron" aria-hidden="true">▾</span>
      </button>
      <div class="occupancy-popover" id="occupancy-popover-${prefix}" role="group" aria-label="Choose adults, children, and rooms" hidden>
        ${[["adults", "Adults", "At least one adult"], ["children", "Children", "Ages 0–17"], ["rooms", "Rooms", ""]].map(([key, label, hint]) => `
          <div class="occupancy-row" data-occupancy-row="${key}">
            <div class="occupancy-label"><strong>${label}</strong>${hint ? `<small>${hint}</small>` : ""}</div>
            <div class="occupancy-stepper">
              <button type="button" data-occupancy-change="${key}" data-step="-1" aria-label="Remove one ${label.toLowerCase()}">−</button>
              <output data-occupancy-count="${key}" aria-live="polite"></output>
              <button type="button" data-occupancy-change="${key}" data-step="1" aria-label="Add one ${label.toLowerCase()}">+</button>
            </div>
          </div>`).join("")}
        <button class="occupancy-done" type="button" data-occupancy-done="${prefix}">Done</button>
      </div>`;
  }

  function occupancyDetails() {
    return `${searchAdults} ${searchAdults === 1 ? "adult" : "adults"}, ${searchChildren} ${searchChildren === 1 ? "child" : "children"}, ${searchRooms} ${searchRooms === 1 ? "room" : "rooms"}`;
  }

  function dateRangeMarkup(prefix) {
    return `<span class="field-label">DATES</span>
      <button class="date-range-trigger" type="button" data-date-toggle="${prefix}" aria-expanded="false" aria-controls="date-picker-${prefix}">
        <svg class="date-range-icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4M8 3v4M3 10h18"></path></svg>
        <span class="date-range-summary" data-date-summary></span><span class="date-range-chevron" aria-hidden="true">▾</span>
      </button>
      <div class="date-picker-popover" id="date-picker-${prefix}" role="dialog" aria-modal="false" aria-label="Select check-in and check-out dates" hidden></div>`;
  }

  function stickySearchMarkup() {
    return `<section class="search-panel search-page-panel detail-search-panel" aria-label="Update your stay search">
      <form class="search-grid stay-search-form">
        <label class="search-field destination-field"><span class="field-label">DESTINATION</span><span class="field-icon" aria-hidden="true">⌕</span><input name="destination" data-search-field="destination" type="search" list="destination-suggestions" maxlength="100" placeholder="Where would you like to go?" autocomplete="off" aria-label="Destination"></label>
        <div class="search-field date-range-field" data-date-range-control="details"></div>
        <div class="search-field guest-field occupancy-field" data-occupancy-control="details"></div>
        <button class="search-submit" type="submit"><span aria-hidden="true">⌕</span> Update search</button>
      </form>
    </section>`;
  }

  function renderSearchControls(scope) {
    const root = scope || document;
    $$("[data-occupancy-control]", root).forEach((control) => {
      control.innerHTML = occupancyMarkup(control.dataset.occupancyControl);
    });
    $$("[data-date-range-control]", root).forEach((control) => {
      control.innerHTML = dateRangeMarkup(control.dataset.dateRangeControl);
    });
  }

  function formatShortDate(dateString) {
    const date = Booking.parseDate(dateString);
    return date ? new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric" }).format(date) : "";
  }

  function renderCalendarMonth(monthOffset) {
    const month = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + monthOffset, 1);
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const firstWeekday = month.getDay();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const label = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric" }).format(month);
    const weekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    let markup = `<section class="date-calendar-month" aria-label="${label}"><h3>${label}</h3><div class="date-weekday-row">${weekdayLabels.map((day) => `<span>${day}</span>`).join("")}</div><div class="date-day-grid">`;
    for (let blank = 0; blank < firstWeekday; blank += 1) markup += '<span class="date-day-spacer" aria-hidden="true"></span>';
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateString = Booking.toDateString(new Date(year, monthIndex, day));
      const isStart = dateString === draftCheckin;
      const isEnd = dateString === draftCheckout;
      const inRange = draftCheckin && draftCheckout && dateString > draftCheckin && dateString < draftCheckout;
      const isToday = dateString === today;
      const classes = ["date-day"];
      if (isStart) classes.push("range-start");
      if (isEnd) classes.push("range-end");
      if (inRange) classes.push("in-range");
      if (isToday) classes.push("is-today");
      markup += `<button class="${classes.join(" ")}" type="button" data-date-value="${dateString}" aria-label="${escapeHtml(prettyDate(dateString, { month: "long", day: "numeric", year: "numeric" }))}" aria-pressed="${isStart || isEnd}"${dateString < minDate ? " disabled" : ""}>${day}</button>`;
    }
    return `${markup}</div></section>`;
  }

  function renderDatePicker(control) {
    const popover = $(".date-picker-popover", control);
    if (!popover) return;
    const minMonth = Booking.parseDate(minDate);
    const canGoBack = calendarMonth.getFullYear() > minMonth.getFullYear() ||
      (calendarMonth.getFullYear() === minMonth.getFullYear() && calendarMonth.getMonth() > minMonth.getMonth());
    const selectionText = draftCheckin && draftCheckout
      ? `${formatShortDate(draftCheckin)} – ${formatShortDate(draftCheckout)}`
      : draftCheckin ? `Check out after ${formatShortDate(draftCheckin)}` : "Choose your check-in date";
    popover.innerHTML = `<div class="date-picker-heading"><div><p class="eyebrow">YOUR STAY</p><strong>Select your dates</strong></div><div class="date-month-controls"><button type="button" data-date-month-step="-1" aria-label="Previous month"${canGoBack ? "" : " disabled"}>‹</button><button type="button" data-date-month-step="1" aria-label="Next month">›</button></div></div>
      <div class="date-calendar-months">${renderCalendarMonth(0)}${renderCalendarMonth(1)}</div>
      <div class="date-picker-footer"><span role="status">${selectionText}</span><button type="button" class="date-picker-done" data-date-done="${control.dataset.dateRangeControl}"${draftCheckin && draftCheckout ? "" : " disabled"}>Done</button></div>`;
  }

  function syncDateRangeControls(scope) {
    const controls = scope ? $$("[data-date-range-control]", scope) : $$("[data-date-range-control]");
    controls.forEach((control) => {
      const summary = $("[data-date-summary]", control);
      if (summary) {
        summary.textContent = `${formatShortDate(searchCheckin)} – ${formatShortDate(searchCheckout)}`;
        const trigger = $("[data-date-toggle]", control);
        if (trigger) trigger.setAttribute("aria-label", `Dates: ${formatShortDate(searchCheckin)} to ${formatShortDate(searchCheckout)}`);
      }
      const popover = $(".date-picker-popover:not([hidden])", control);
      if (popover) renderDatePicker(control);
    });
  }

  function closeDatePicker(popover, commit, restoreFocus) {
    if (!popover) return;
    if (commit && draftCheckin && draftCheckout && draftCheckin >= minDate && draftCheckout > draftCheckin) {
      searchCheckin = draftCheckin;
      searchCheckout = draftCheckout;
      const selectedDate = Booking.parseDate(searchCheckin);
      calendarMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
    }
    popover.hidden = true;
    const trigger = $(`[aria-controls="${popover.id}"]`);
    if (trigger) {
      trigger.setAttribute("aria-expanded", "false");
      if (restoreFocus) trigger.focus();
    }
    if (commit) {
      syncSearchForms();
      replaceSearchParams();
      if (activeTab === "place") {
        const offering = state.offerings.find((item) => item.id === selectedOfferingId);
        if (offering) updatePlaceAvailability(offering, searchCheckin, searchCheckout, searchGuests);
      }
      if (activeTab === "search") renderOfferings();
    }
  }

  function syncOccupancyControls(scope) {
    const controls = scope ? $$("[data-occupancy-control]", scope) : $$("[data-occupancy-control]");
    controls.forEach((control) => {
      const summary = $("[data-occupancy-summary]", control);
      if (summary) {
        summary.textContent = `${searchAdults} ${searchAdults === 1 ? "adult" : "adults"} · ${searchChildren} ${searchChildren === 1 ? "child" : "children"} · ${searchRooms} ${searchRooms === 1 ? "room" : "rooms"}`;
      }
      const values = { adults: searchAdults, children: searchChildren, rooms: searchRooms };
      Object.keys(values).forEach((key) => {
        const output = $(`[data-occupancy-count="${key}"]`, control);
        if (output) output.value = String(values[key]);
      });
      $$("[data-occupancy-change]", control).forEach((button) => {
        const key = button.dataset.occupancyChange;
        const value = values[key];
        const step = Number(button.dataset.step);
        const minimum = key === "children" ? 0 : 1;
        const maximum = key === "rooms" ? 8 : 20;
        button.disabled = step < 0
          ? value <= minimum
          : value >= maximum || (key !== "rooms" && searchGuests >= 20);
      });
    });
  }

  function closeOccupancyPopover(popover, restoreFocus) {
    if (!popover) return;
    popover.hidden = true;
    const trigger = $(`[aria-controls="${popover.id}"]`);
    if (!trigger) return;
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger.focus();
  }

  function updatePlaceAvailability(offering, checkin, checkout, guests) {
    const message = $("#place-availability-message");
    const requestButton = $("#place-request-booking");
    if (!message || !requestButton) return;
    const available = Booking.isAvailable(offering, checkin, checkout,
      state.bookings.concat(state.unavailableDates), guests);
    const nights = Booking.getNights(checkin, checkout);
    message.textContent = available
      ? `✓ Available for ${nights} ${nights === 1 ? "night" : "nights"}`
      : "✕ Unavailable for selected dates";
    message.classList.toggle("is-available", available);
    message.classList.toggle("is-unavailable", !available);
    const nightlySummary = $("#place-price-nights");
    const totalSummary = $("#place-price-total");
    if (nightlySummary) nightlySummary.textContent = `${money(offering.price)} × ${nights} ${nights === 1 ? "night" : "nights"}`;
    if (totalSummary) totalSummary.textContent = `Total: ${money(Number(offering.price) * nights)}`;
    requestButton.disabled = !available;
  }

  renderSearchControls(document);

  function syncSearchForms() {
    $$(".stay-search-form").forEach((form) => {
      $('[data-search-field="destination"]', form).value = searchTerm;
    });
    syncOccupancyControls();
    syncDateRangeControls();
  }
  syncSearchForms();

  function writeSearchParams(url) {
    url.searchParams.set("destination", searchTerm);
    url.searchParams.set("checkIn", searchCheckin);
    url.searchParams.set("checkOut", searchCheckout);
    url.searchParams.set("guests", String(searchGuests));
    url.searchParams.set("adults", String(searchAdults));
    url.searchParams.set("children", String(searchChildren));
    url.searchParams.set("rooms", String(searchRooms));
    url.searchParams.delete("city");
    url.searchParams.delete("checkin");
    url.searchParams.delete("checkout");
    return url;
  }

  if (["city", "checkin", "checkout"].some((key) => initialSearchParams.has(key))) {
    window.history.replaceState(window.history.state, "", writeSearchParams(new URL(window.location.href)));
  }

  function replaceSearchParams() {
    if (activeTab !== "search" && activeTab !== "place") return;
    const url = writeSearchParams(new URL(window.location.href));
    window.history.replaceState(window.history.state, "", url);
  }

  async function refreshSharedData() {
    const shared = await GatherData.loadData(currentUser);
    sharedServiceError = null;
    state.offerings.splice(0, state.offerings.length, ...shared.offerings);
    state.bookings.splice(0, state.bookings.length, ...shared.bookings);
    state.favorites.splice(0, state.favorites.length, ...shared.favorites);
    state.unavailableDates.splice(0, state.unavailableDates.length, ...shared.unavailableDates);
    hotelSchemaAvailable = Boolean(shared.hotelSchemaAvailable);
    availabilitySearchKey = "";
    propertyAvailability.clear();
    renderAccountButton();
    renderAll();
  }

  function watchBookingUpdates() {
    const identity = currentUser && ["guest", "host", "admin"].includes(currentUser.role)
      ? `${currentUser.id}:${currentUser.role}`
      : null;
    if (identity && identity === bookingUpdatesIdentity && bookingUpdatesChannel) return;
    if (bookingUpdatesChannel) {
      GatherData.client.removeChannel(bookingUpdatesChannel);
      bookingUpdatesChannel = null;
      bookingUpdatesIdentity = null;
    }
    if (!identity) return;
    bookingUpdatesChannel = GatherData.onBookingUpdates(currentUser.id, currentUser.role, (updatedBooking, eventType) => {
      const index = state.bookings.findIndex((booking) => booking.id === updatedBooking.id);
      const previousStatus = index >= 0 ? state.bookings[index].status : null;
      if (index < 0) {
        state.bookings.push(updatedBooking);
      } else {
        state.bookings[index] = updatedBooking;
      }
      if (updatedBooking.propertyId) {
        availabilitySearchKey = "";
        propertyAvailability.clear();
      }
      renderAll();
      if (eventType === "INSERT" && currentUser.role !== "guest") {
        showToast("A new booking request arrived for your listing.");
      } else if (index >= 0 && currentUser.role === "guest") {
        const statusMessage = {
          confirmed: "Your stay request was accepted by the host.",
          rejected: "Your stay request was declined by the host.",
          cancelled: "Your stay request was cancelled."
        }[updatedBooking.status];
        if (previousStatus !== updatedBooking.status && statusMessage) showToast(statusMessage);
      }
    });
    bookingUpdatesIdentity = identity;
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function money(value) {
    return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 }).format(Number(value) || 0);
  }

  function bookingReference(booking) {
    const savedReference = String(booking.reference || "");
    if (/^PH-\d{4}-[A-Z0-9]{4}$/i.test(savedReference)) return savedReference.toUpperCase();
    const referenceYear = String(booking.createdAt || booking.checkin || today).slice(0, 4);
    const suffix = String(booking.id || "").replace(/[^a-z0-9]/gi, "").slice(-4).toUpperCase().padStart(4, "0");
    return `PH-${referenceYear}-${suffix}`;
  }

  function displayTime(value, fallback) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ""));
    if (!match) return fallback;
    const date = new Date(Date.UTC(2000, 0, 1, Number(match[1]), Number(match[2])));
    return new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(date);
  }

  function prettyDate(dateString, options) {
    const date = Booking.parseDate(dateString);
    return date ? new Intl.DateTimeFormat(undefined, options || { month: "short", day: "numeric", year: "numeric" }).format(date) : dateString;
  }

  function stayDates(checkin, checkout) {
    return `${prettyDate(checkin)} – ${prettyDate(checkout)}`;
  }

  function photoUrl(image, width) {
    if (/^https?:\/\//i.test(String(image || ""))) return image;
    if (/^(?:\/|\.\/|assets\/)/i.test(String(image || ""))) return image;
    return `https://images.unsplash.com/${encodeURIComponent(image || "photo-1449158743715-0a90ebb6d2d8")}?auto=format&fit=crop&w=${width || 900}&q=80`;
  }

  function offeringPhotoAlt(offering) {
    const propertyPhotos = {
      "assets/stays/isla-cabana-resort.jpg": "Isla Cabana Resort in Siargao",
      "assets/stays/the-manor-camp-john-hay.jpg": "The Manor at Camp John Hay in Baguio",
      "assets/stays/henann-resort-alona-beach.jpg": "Henann Resort Alona Beach in Panglao",
      "assets/stays/two-seasons-coron-island.jpg": "Two Seasons Coron Island Resort in Palawan",
      "assets/stays/the-peninsula-manila-lobby.jpg": "Lobby of The Peninsula Manila in Makati City",
      "assets/stays/shangri-la-the-fort.jpg": "Shangri-La The Fort in Bonifacio Global City",
      "assets/stays/hotel-luna-courtyard.jpg": "Courtyard dining area at Hotel Luna in Vigan",
      "assets/stays/taal-vista-hotel-exterior.jpg": "Taal Vista Hotel exterior in Tagaytay",
      "assets/stays/dusit-thani-manila.jpg": "Dusit Thani Manila at dusk",
      "assets/stays/the-manila-hotel.jpg": "The Manila Hotel exterior at night",
      "assets/stays/okada-manila.jpg": "Okada Manila resort complex in Parañaque",
      "assets/stays/discovery-shores-boracay.jpg": "Discovery Shores Boracay resort and pool",
      "assets/stays/amorita-resort.jpg": "Amorita Resort pool at dusk on Panglao Island",
      "assets/stays/bohol-beach-club.jpg": "Bohol Beach Club grounds and beachfront on Panglao Island",
      "assets/stays/shangri-la-mactan-cebu.jpg": "Shangri-La Mactan resort pool and seaside grounds",
      "assets/stays/radisson-blu-cebu.jpg": "Radisson Blu Cebu tower at night",
      "assets/stays/seda-ayala-center-cebu.jpg": "Seda Ayala Center Cebu in Cebu Business Park",
      "assets/stays/anya-resort-tagaytay.jpg": "Anya Resort Tagaytay entrance",
      "assets/stays/lagen-island-el-nido.jpg": "El Nido Resorts Lagen Island pool and cottages",
      "assets/stays/dusit-thani-residence-davao.jpg": "Dusit Thani Residence Davao hotel exterior",
      "assets/stays/seda-centrio-cdo.jpg": "Seda Centrio hotel pool in Cagayan de Oro",
      "assets/stays/las-casas-bataan.jpg": "Las Casas Filipinas de Acuzar heritage buildings in Bagac",
      "assets/stays/richmonde-hotel-iloilo.jpg": "Richmonde Hotel Iloilo rooftop pool and hotel",
      "assets/stays/crimson-hotel-filinvest.jpg": "Crimson Hotel Filinvest City pool and tower",
      "assets/stays/belmont-hotel-manila.jpg": "Belmont Hotel Manila pool at dusk"
    };
    return propertyPhotos[offering.image] || `Representative destination photo for ${offering.location}`;
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => elements.toast.classList.remove("visible"), 3000);
  }

  function copyTextFallback(value) {
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    try {
      field.select();
      return document.execCommand("copy");
    } finally {
      field.remove();
    }
  }

  async function copyPromoCode(value) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch (error) {
        if (copyTextFallback(value)) return true;
        throw error;
      }
    }
    return copyTextFallback(value);
  }

  function selectPromoText(button) {
    const code = button.parentElement.querySelector("code");
    if (!code) return;
    const range = document.createRange();
    range.selectNodeContents(code);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function showWelcomeGate() {
    elements.welcomeGate.classList.remove("hidden");
    document.body.classList.add("welcome-gate-open");
    window.requestAnimationFrame(() => {
      if (elements.welcomeGate.classList.contains("hidden")) return;
      $("#welcome-acknowledge-all").focus();
    });
  }

  function showBookingDisclaimer() {
    showWelcomeGate();
  }

  function dismissWelcomeGate() {
    if (!$("#welcome-dismiss").disabled) {
      try {
        window.localStorage.setItem("gather_welcome_acknowledged", "true");
      } catch (_) {}
    }
    elements.welcomeGate.classList.add("hidden");
    document.body.classList.remove("welcome-gate-open");
    window.sessionStorage.setItem("gather-booking-disclaimer-accepted", "true");
  }

  function requestConfirmation({ title, message, confirmLabel, danger }) {
    if (pendingConfirmation) closeConfirmation(false);
    const backdrop = $("#confirmation-modal");
    $("#confirmation-title").textContent = title;
    $("#confirmation-message").textContent = message;
    const confirmButton = $("[data-confirm-accept]");
    confirmButton.textContent = confirmLabel || "Confirm";
    confirmButton.classList.toggle("button-danger", Boolean(danger));
    confirmationPreviousFocus = document.activeElement;
    backdrop.classList.remove("hidden");
    backdrop.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    return new Promise((resolve) => {
      pendingConfirmation = resolve;
      $("[data-confirm-cancel]").focus();
    });
  }

  function closeConfirmation(confirmed) {
    if (!pendingConfirmation) return;
    const resolve = pendingConfirmation;
    pendingConfirmation = null;
    const backdrop = $("#confirmation-modal");
    backdrop.classList.add("hidden");
    backdrop.setAttribute("aria-hidden", "true");
    if (elements.modal.classList.contains("hidden")) document.body.classList.remove("modal-open");
    if (confirmationPreviousFocus && confirmationPreviousFocus.isConnected) confirmationPreviousFocus.focus();
    confirmationPreviousFocus = null;
    resolve(confirmed);
  }

  function navigate(tab, updateLocation) {
    if (tab === "place" && !state.offerings.some((offering) => offering.id === selectedOfferingId)) {
      tab = "search";
      selectedOfferingId = null;
    }
    if (tab === "bookings" && !currentUser) {
      openAuthModal("signin", "guest", { type: "bookings" });
      return;
    }
    if (tab === "manage" && !currentUser) {
      openAuthModal("signup", "host", { type: "manage" });
      return;
    }
    if (tab === "manage" && currentUser.role === "guest") {
      activateHostAccount();
      return;
    }
    activeTab = tab;
    document.body.classList.toggle("stays-view-active", tab === "search");
    document.body.classList.toggle("discover-view-active", tab === "home");
    if (tab === "place") recordRecentlyViewed(selectedOfferingId);
    document.title = tab === "place"
      ? `${state.offerings.find((offering) => offering.id === selectedOfferingId).name} — Gather`
      : "Gather — Places that feel like somewhere";
    const nextUrl = new URL(window.location.href);
    if (tab === "search" || tab === "place") writeSearchParams(nextUrl);
    nextUrl.hash = tab === "place" ? `place/${encodeURIComponent(selectedOfferingId)}`
      : tab === "voucher" ? `voucher/${encodeURIComponent(voucherBookingId || "")}` : tab;
    if (updateLocation !== false && nextUrl.href !== window.location.href) {
      window.history.pushState(null, "", nextUrl);
    }
    $$(".view").forEach((view) => {
      const active = view.id === `${tab}-view`;
      view.classList.toggle("active", active);
      view.hidden = !active;
    });
    $$(".nav-link[data-tab-link]").forEach((link) => {
      const active = link.dataset.tabLink === (tab === "place" ? "search" : tab);
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    if (tab === "search") {
      syncSearchForms();
      renderCategories();
      renderOfferings();
      $("#stay-results-column").scrollTop = 0;
      window.requestAnimationFrame(() => stayMap && stayMap.invalidateSize({ pan: false }));
    }
    if (tab === "home") {
      renderFeaturedOfferings();
      renderRecentlyViewed();
    }
    if (tab === "place") renderPlaceDetails(state.offerings.find((offering) => offering.id === selectedOfferingId));
    if (tab === "bookings") renderBookings();
    if (tab === "voucher") renderVoucher();
    if (tab === "manage") renderManager();
    $("#account-dropdown").classList.add("hidden");
    $("#account-button").setAttribute("aria-expanded", "false");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startSession(account) {
    currentUser = account;
    renderAccountButton();
    return refreshSharedData();
  }

  async function activateHostAccount() {
    if (!currentUser || hostActivationPending) return;
    if (currentUser.isAnonymous) {
      showToast("Create a full Gather account before listing a place.");
      return;
    }
    hostActivationPending = true;
    try {
      currentUser = await GatherData.enableHostAccount();
      await startSession(currentUser);
      navigate("manage");
      openOfferingForm();
      showToast("Host access enabled on your Gather account.");
    } catch (error) {
      console.error("Could not enable host access.", error);
      showToast(`Could not enable host access: ${error.message}`);
    } finally {
      hostActivationPending = false;
    }
  }

  async function endSession() {
    await GatherData.signOut();
    currentUser = null;
    $("#account-dropdown").classList.add("hidden");
    $("#account-button").setAttribute("aria-expanded", "false");
    renderAccountButton();
    renderBookings();
    renderManager();
    navigate("home");
  }

  function signOutConfirmation() {
    if (!currentUser) return null;
    return {
      title: currentUser.isAnonymous ? "End this guest session?" : "Sign out of Gather?",
      message: currentUser.isAnonymous
        ? currentUser.role === "host"
          ? "This browser will lose access to your host session. Your listings and booking requests will remain saved, but you will no longer be able to manage those listings or view your requests."
          : "This browser will lose access to your trip list. Your booking requests will remain saved, but you will no longer be able to view or cancel them."
        : "You’ll be signed out on this device. Your account, listings, and bookings will remain saved.",
      confirmLabel: "Sign out"
    };
  }

  async function confirmAndEndSession() {
    const confirmation = signOutConfirmation();
    if (!confirmation || !await requestConfirmation(confirmation)) return false;
    await endSession();
    return true;
  }

  function renderAccountButton() {
    const button = $("#account-button");
    if (!currentUser) {
      $("#manage-nav-label").textContent = "List your property";
      $("#account-button-label").textContent = "Sign in";
      $(".profile-dot", button).textContent = "G";
      button.setAttribute("aria-label", "Sign in or create a Gather account");
      $("#account-dropdown").innerHTML = "";
      return;
    }
    $("#manage-nav-label").textContent = currentUser.role === "admin" ? "Admin dashboard" : "List your property";
    $("#account-button-label").textContent = currentUser.name.split(/\s+/)[0];
    $(".profile-dot", button).textContent = currentUser.name.trim().charAt(0).toUpperCase();
    button.setAttribute("aria-label", `Account menu for ${currentUser.name}`);
    const roleLabel = currentUser.role === "admin" ? "GATHER ADMIN" : currentUser.role === "host" ? "GATHER HOST" : "GATHER GUEST";
    const dashboard = currentUser.role === "admin"
      ? `<button type="button" class="account-menu-link" data-account-action="manage">Admin dashboard <span>→</span></button>`
      : currentUser.role === "host"
        ? `<button type="button" class="account-menu-link" data-account-action="manage">Host dashboard <span>→</span></button>`
        : "";
    $("#account-dropdown").innerHTML = `
      <div class="account-menu-heading"><span class="profile-dot">${escapeHtml(currentUser.name.charAt(0).toUpperCase())}</span><div><strong>${escapeHtml(currentUser.name)}</strong><small>${currentUser.isAnonymous ? "Guest session" : escapeHtml(currentUser.email)}</small><span class="account-role">${roleLabel}</span></div></div>
      <button type="button" class="account-menu-link" data-account-action="bookings">My trips <span>→</span></button>
      <button type="button" class="account-menu-link" data-account-action="wishlist">Saved stays <span>→</span></button>
      <button type="button" class="account-menu-link" data-account-action="profile">Profile settings <span>→</span></button>
      ${dashboard}
      <button type="button" class="account-menu-link signout-link" data-account-action="signout">Sign out</button>`;
  }

  function openProfileSettings() {
    if (!currentUser) {
      openAuthModal("signin", "guest", null);
      return;
    }
    const hostAccessOption = currentUser.role === "guest"
      ? `<section class="profile-option-card"><div><strong>Host access</strong><p>List and manage a place with this same Gather account.</p></div><button class="button button-outline" id="profile-enable-host-access" type="button">Start hosting <span aria-hidden="true">→</span></button></section>`
      : `<section class="profile-option-card"><div><strong>Host access</strong><p>${currentUser.role === "admin" ? "Administrator access is active." : "Host tools are active for this account."}</p></div></section>`;
    elements.modal.classList.remove("auth-backdrop", "auth-modal");
    elements.modalContent.innerHTML = `<div class="modal-heading"><span class="modal-kicker">YOUR GATHER ACCOUNT</span><h2 id="modal-title">Profile <em>settings.</em></h2><p>Keep your name and Philippine mobile number ready for checkout.</p></div>
      <form class="offering-form" id="profile-settings-form">
        <label>Full name<input name="fullName" value="${escapeHtml(currentUser.name || "")}" minlength="2" maxlength="80" autocomplete="name" required><small class="field-help">Use your real name; numbers aren't allowed.</small></label>
        <label>Email address<input type="email" value="${escapeHtml(currentUser.email || "")}" readonly><small class="field-help">Used to sign in to your Gather account.</small></label>
        <label>Mobile number<input name="phone" type="tel" value="${escapeHtml(currentUser.phone || "")}" pattern="\\+639[0-9]{9}" maxlength="13" autocomplete="tel" placeholder="+639171234567"><small class="field-help">Optional · use +639 followed by 9 digits.</small></label>
        ${hostAccessOption}
        <p class="form-error hidden" id="profile-settings-error" role="alert"></p>
        <div class="confirm-row"><span class="form-hint">Only you and authorized Gather admins can view your profile.</span><button class="button button-primary" type="submit">Save profile</button></div>
      </form>`;
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  async function saveProfileSettings(form) {
    const data = new FormData(form);
    const error = $("#profile-settings-error");
    const submit = $('button[type="submit"]', form);
    const fullName = String(data.get("fullName") || "").trim();
    const phone = String(data.get("phone") || "").trim();
    error.classList.add("hidden");
    submit.disabled = true;
    try {
      const validName = Booking.validateGuestName(fullName);
      currentUser = await GatherData.updateCurrentProfile(validName, phone);
      renderAccountButton();
      closeModal();
      showToast("Profile details saved.");
    } catch (caught) {
      error.textContent = caught.message;
      error.classList.remove("hidden");
      submit.disabled = false;
    }
  }

  function openAuthModal(mode, role, intent) {
    authIntent = intent || null;
    const isSignup = mode === "signup";
    $(".modal", elements.modal).classList.add("auth-modal");
    elements.modal.classList.add("auth-backdrop");
    elements.modalContent.innerHTML = `
      <div class="auth-heading"><span class="auth-logo" aria-hidden="true">g</span><p class="modal-kicker">GATHER ACCOUNT</p><h2 id="modal-title">${isSignup ? "Come on in." : "Welcome back."}</h2><p>${isSignup ? "Create one account to find stays, book, or list a place." : "Sign in to pick up right where you left off."}</p></div>
      <form class="auth-form" id="auth-form">
        ${isSignup ? `<label>Your name<input name="name" required minlength="2" maxlength="80" autocomplete="name" placeholder="Alex Morgan"><small class="field-help">Use your real name; numbers aren't allowed.</small></label>` : ""}
        <label>Email address<input name="email" type="email" required maxlength="160" autocomplete="email" placeholder="alex@gmail.com"></label>
        <label>Password<input name="password" type="password" required minlength="${isSignup ? "8" : "1"}" maxlength="128" autocomplete="${isSignup ? "new-password" : "current-password"}" placeholder="${isSignup ? "At least 8 characters" : "Your password"}"></label>
        <p class="auth-error form-error hidden" id="form-error" role="alert"></p>
        <button class="button button-dark auth-submit" type="submit">${isSignup ? "Create my account" : "Sign in"} <span aria-hidden="true">→</span></button>
      </form>
      <p class="auth-switch">${isSignup ? "Already have an account?" : "New to Gather?"} <button type="button" data-auth-mode="${isSignup ? "signin" : "signup"}" data-auth-role="${role}">${isSignup ? "Sign in" : "Create an account"}</button></p>
      <p class="auth-local-note">Gather accounts are securely managed and shared across your devices.</p>`;
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    $("#auth-form").addEventListener("submit", submitAuth);
    $('[name="email"]', $("#auth-form")).focus();
  }

  async function submitAuth(event) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const isSignup = formData.has("name");
    const error = $("#form-error");
    const button = $(".auth-submit");
    try {
      let account;
      if (isSignup) {
        formData.set("name", Booking.validateGuestName(formData.get("name")));
        const role = authIntent && authIntent.type === "manage" ? "host" : "guest";
        const confirmed = await requestConfirmation({
          title: `Create your ${role === "host" ? "host" : "guest"} account?`,
          message: `Gather will create an account for ${String(formData.get("email")).trim()}. ${role === "host" ? "Your host profile will let you publish property listings." : "Your guest profile will let you save and book stays."} You may need to confirm your email before signing in.`,
          confirmLabel: "Create account"
        });
        if (!confirmed) return;
      }
      button.disabled = true;
      button.textContent = isSignup ? "Creating account…" : "Signing in…";
      if (isSignup) {
        const result = await GatherData.signUp({
          name: formData.get("name"), email: formData.get("email"),
          password: formData.get("password"), role: formData.get("role")
        });
        if (result.needsEmailConfirmation) {
          closeModal();
          showToast("Check your email to confirm your Gather account, then sign in.");
          return;
        }
        account = result.profile;
      } else {
        account = await GatherData.signIn({ email: formData.get("email"), password: formData.get("password") });
      }
      if (authIntent && authIntent.type === "manage" && !isSignup && account.role === "guest") {
        account = await GatherData.enableHostAccount();
      }
      if (authIntent && authIntent.type === "manage" && !["host", "admin"].includes(account.role)) {
        throw new Error("This part of Gather is for hosts and administrators. Create a host account or sign in with one.");
      }
      const intent = authIntent;
      authIntent = null;
      await startSession(account);
      dismissWelcomeGate();
      closeModal();
      showToast(`Welcome${isSignup ? " to Gather" : " back"}, ${account.name.split(/\s+/)[0]}.`);
      if (intent && intent.type === "booking") openBookingModal(intent.offeringId);
      else if (intent && intent.type === "manage") {
        navigate("manage");
        openOfferingForm();
      }
      else if (intent && intent.type === "bookings") navigate("bookings");
      else if (account.role === "host" || account.role === "admin") navigate("manage");
      else navigate("home");
    } catch (caught) {
      error.textContent = caught.message;
      error.classList.remove("hidden");
      button.disabled = false;
      button.innerHTML = `${isSignup ? "Create my account" : "Sign in"} <span aria-hidden="true">→</span>`;
    }
  }

  function recordRecentlyViewed(offeringId) {
    if (!offeringId || !state.offerings.some((offering) => offering.id === offeringId)) return;
    recentlyViewedIds = [offeringId, ...recentlyViewedIds.filter((id) => id !== offeringId)].slice(0, 4);
    try {
      window.localStorage.setItem(recentlyViewedStorageKey, JSON.stringify(recentlyViewedIds));
    } catch (error) {
      console.warn("Could not save recently viewed Gather stays.", error);
    }
  }

  function renderRecentlyViewed() {
    const section = $("#recently-viewed-section");
    const grid = $("#recently-viewed-grid");
    if (!section || !grid) return;
    const recent = recentlyViewedIds.slice(0, 4)
      .map((id) => state.offerings.find((offering) => offering.id === id))
      .filter(Boolean);
    section.hidden = recent.length === 0;
    const recentIds = new Set(recent.map((offering) => offering.id));
    const recommendations = ["luntian-city-hotel", "vigan-heritage-inn", "tagaytay-farmstay", "bgc-serviced-suite"]
      .filter((id) => !recentIds.has(id))
      .map((id) => state.offerings.find((offering) => offering.id === id))
      .filter(Boolean);
    grid.innerHTML = recent.concat(recommendations).slice(0, 4).map((offering) => renderOfferingCard(offering)).join("");
    observeOfferingsOnScroll(grid);
  }

  function refreshPropertyAvailability() {
    if (!hotelSchemaAvailable || !state.offerings.some((offering) => offering.property)) return;
    const key = `${searchCheckin}|${searchCheckout}`;
    if (key === availabilitySearchKey) return;
    availabilitySearchKey = key;
    availabilityRequestId += 1;
    const requestId = availabilityRequestId;
    propertyAvailability.clear();
    GatherData.getPropertyAvailability(searchCheckin, searchCheckout).then((rows) => {
      if (requestId !== availabilityRequestId) return;
      rows.forEach((row) => propertyAvailability.set(row.propertyId, row.availableRooms));
      if (activeTab === "search") renderOfferings();
      if (activeTab === "home") renderRecentlyViewed();
    }).catch((error) => {
      if (requestId !== availabilityRequestId) return;
      console.error("Could not load date-specific hotel inventory.", error);
      if (availabilityErrorSearchKey !== key) {
        availabilityErrorSearchKey = key;
        showToast("Live room counts are unavailable. Final inventory is checked before booking.");
      }
    });
  }

  function getFilteredOfferings() {
    const query = searchTerm.toLowerCase();
    const filtered = state.offerings.filter((offering) => {
      const matchesQuery = !query || query === "philippines" || query === "pilipinas" ||
        `${offering.name} ${offering.category} ${offering.description} ${offering.location} ${(offering.amenities || []).join(" ")}`.toLowerCase().includes(query);
      const matchesCategory = selectedCategory === "All stays" || stayTypeGroup(offering) === selectedCategory;
      const matchesSavedOnly = !savedOnly || state.favorites.includes(offering.id);
      const matchesRegion = !selectedRegion || (offering.property && offering.property.region === selectedRegion);
      const amenityNames = (offering.amenities || []).map((amenity) => String(amenity).toLowerCase());
      const matchesAmenities = Array.from(selectedAmenities).every((amenity) => amenityNames.includes(amenity.toLowerCase()));
      const paymentMethods = offering.paymentMethods || ["gcash", "maya", "card", "pay_at_property"];
      const matchesPayments = Array.from(selectedPaymentMethods).every((method) => paymentMethods.includes(method));
      const availableRooms = offering.property ? propertyAvailability.get(offering.propertyId) : undefined;
      const datesAvailable = offering.property
        ? availableRooms === undefined || availableRooms >= searchRooms
        : Booking.isAvailable(offering, searchCheckin, searchCheckout, state.bookings.concat(state.unavailableDates), searchGuests);
      return Number(offering.price) > 0 && matchesQuery && matchesCategory && matchesSavedOnly && matchesRegion && matchesAmenities && matchesPayments &&
        Number(offering.guests) >= searchGuests && Number(offering.price) <= maxPrice &&
        Number(offering.rating || 0) >= minRating &&
        datesAvailable;
    });
    if (sortMode === "price") filtered.sort((a, b) => Number(a.price) - Number(b.price));
    if (sortMode === "rating") filtered.sort((a, b) => Number(b.reviews > 0) - Number(a.reviews > 0) || Number(b.rating) - Number(a.rating));
    if (sortMode === "reviews") filtered.sort((a, b) => Number(b.reviews) - Number(a.reviews));
    return filtered;
  }

  function renderCategories() {
    const categories = ["All stays", "Hotels", "Beach Resorts", "Staycation Condos", "Villas & Cabins", "Heritage & Boutique"];
    if (!categories.includes(selectedCategory)) selectedCategory = "All stays";
    elements.categories.innerHTML = categories.map((category) => {
      const count = category === "All stays" ? state.offerings.length
        : state.offerings.filter((offering) => stayTypeGroup(offering) === category).length;
      const empty = count === 0;
      return `<button type="button" class="category-pill${category === selectedCategory ? " selected" : ""}" data-category="${escapeHtml(category)}" aria-pressed="${category === selectedCategory}"${empty ? " disabled aria-disabled=\"true\"" : ""}><span>${escapeHtml(category)}</span><small>${count}</small></button>`;
    }).join("");
    $("#saved-count").textContent = String(state.favorites.length);
    $("#saved-only-filter").disabled = state.favorites.length === 0 && !savedOnly;
    $("#saved-only-filter").checked = savedOnly;
  }

  function stayTypeGroup(offering) {
    const type = String(offering.property && offering.property.type || offering.category || "").toLowerCase();
    if (/heritage|boutique|inn/.test(type)) return "Heritage & Boutique";
    if (/condo|apartment|staycation|serviced/.test(type)) return "Staycation Condos";
    if (/villa|kubo|cabin|farm|nature|mountain escape|retreat/.test(type)) return "Villas & Cabins";
    if (/beach|resort|island/.test(type)) return "Beach Resorts";
    return "Hotels";
  }

  const defaultCardHighlights = {
    "isla-norte": "A laid-back Siargao base near General Luna’s surf breaks and island cafés.",
    "amihan-cabin": "A pine-shaded Baguio retreat inside the Camp John Hay grounds.",
    "bahay-tala": "A Panglao resort within reach of Alona Beach’s waterfront.",
    "coron-cove": "An island hideaway in Coron, surrounded by limestone scenery and sea views.",
    "luntian-city-hotel": "A Makati city stay close to the central business district.",
    "bgc-serviced-suite": "An urban stay in Bonifacio Global City.",
    "vigan-heritage-inn": "A heritage-inspired stay in Vigan’s historic center.",
    "tagaytay-farmstay": "A Tagaytay getaway overlooking the Taal landscape.",
    "peninsula-makati": "A Makati base near Ayala Center and the city’s business district.",
    "manila-hotel-ermita": "A heritage stay by Manila Bay and Rizal Park.",
    "okada-manila": "A Parañaque resort stay in Entertainment City.",
    "discovery-shores-boracay": "A Boracay beachfront escape on the island’s White Beach.",
    "amorita-bohol": "A hillside Panglao stay beside the Alona Beach area.",
    "bohol-beach-club": "A beachfront base on Panglao’s southern coast.",
    "shangri-la-mactan": "A Mactan Island resort with convenient Cebu connections.",
    "radisson-blu-cebu": "A Cebu City base near the North Reclamation Area.",
    "seda-cebu": "A contemporary city stay in Cebu Business Park.",
    "anya-tagaytay": "A quiet Tagaytay retreat with gardens and cool highland air.",
    "lagen-island-el-nido": "An island stay within El Nido’s Bacuit Bay.",
    "dusit-davao": "An urban stay in Davao City’s Lanang district.",
    "seda-centrio-cdo": "A Cagayan de Oro city stay near the Centrio district.",
    "richmonde-iloilo": "A city break in Iloilo Business Park.",
    "las-casas-bataan": "A heritage-inspired retreat in Bagac, Bataan.",
    "crimson-filinvest": "A business-friendly stay in Filinvest City, Alabang.",
    "belmont-manila": "A Pasay City base near Newport City and the airport."
  };

  function cardHighlight(offering) {
    const description = String(offering.description || "");
    if (/send a request to check current room availability and terms/i.test(description)) {
      return defaultCardHighlights[offering.id] || `A comfortable stay in ${String(offering.location || "the Philippines").split(",")[0]}.`;
    }
    return description || "Explore this Philippine stay at your own pace.";
  }

  function renderOfferingCard(offering) {
    const property = offering.property;
    const originalPrice = Number(offering.originalPricePhp);
    const hasDiscount = Number.isFinite(originalPrice) && originalPrice > Number(offering.price);
    const reviewCount = Math.max(0, Number(property ? property.reviewCount : offering.reviews) || 0);
    const guestRating = Number(property ? property.rating : offering.rating);
    const hasReviewScore = reviewCount > 0 && Number.isFinite(guestRating) && guestRating > 0;
    const starRating = hasReviewScore ? guestRating : 0;
    const bookingStatus = property && property.instantConfirmation || offering.instantConfirmation
      ? "Instant confirmation" : "Booking by request";
    const description = cardHighlight(offering);
    const locationRating = hasReviewScore
      ? `<span class="location-rating" aria-label="${starRating.toFixed(1)} out of 5 from ${reviewCount} published reviews">· <span aria-hidden="true">★</span> ${starRating.toFixed(1)}</span>`
      : "";
    const nights = Math.max(1, Booking.getNights(searchCheckin, searchCheckout));
    const stayTotal = Number(offering.price) * nights * Math.max(1, searchRooms);
    const stayTotalMarkup = activeTab === "search" ? `<span class="stay-total"> · ${money(stayTotal)} total</span>` : "";
    return `
      <article class="offering-card" data-offering-card="${escapeHtml(offering.id)}">
        <div class="card-photo-wrap">
          <button type="button" class="photo-button" data-open-offering="${escapeHtml(offering.id)}" aria-label="View details for ${escapeHtml(offering.name)}">
            <img class="card-photo" src="${photoUrl(offering.image)}" alt="${escapeHtml(offeringPhotoAlt(offering))}" loading="lazy">
          </button>
          <button type="button" class="favorite-button${state.favorites.includes(offering.id) ? " saved" : ""}" data-favorite="${escapeHtml(offering.id)}" aria-label="${state.favorites.includes(offering.id) ? "Remove" : "Save"} ${escapeHtml(offering.name)} ${state.favorites.includes(offering.id) ? "from" : "to"} favorites" aria-pressed="${state.favorites.includes(offering.id)}">${state.favorites.includes(offering.id) ? "♥" : "♡"}</button>
        </div>
        <div class="offering-open">
          <div class="offering-details">
            <div class="offering-title-row"><div><p class="offering-location">${escapeHtml(offering.location)}${locationRating ? ` ${locationRating}` : ""}</p><h3>${escapeHtml(offering.name)}</h3></div></div>
            <div class="category-badge-row card-perks-row"><p class="offering-category">${escapeHtml(offering.category)}</p><span class="card-perk">${bookingStatus}</span></div>
            <p class="offering-summary">${escapeHtml(description)}</p>
          </div>
          <div class="offering-bottom">
            <div class="price-action"><span class="price">${hasDiscount ? `<del>${money(originalPrice)}</del> ` : ""}<small>From </small>${money(offering.price)}<small> / night</small>${stayTotalMarkup}</span><button type="button" class="card-dates-button" data-open-offering="${escapeHtml(offering.id)}">View details <span aria-hidden="true">→</span></button></div>
          </div>
        </div>
      </article>
    `;
  }

  function renderFeaturedOfferings() {
    const featuredIds = ["luntian-city-hotel", "vigan-heritage-inn", "tagaytay-farmstay", "bgc-serviced-suite"];
    const featured = featuredIds.map((id) => state.offerings.find((offering) => offering.id === id)).filter(Boolean);
    $("#home-featured-grid").innerHTML = featured.map((offering) => renderOfferingCard(offering)).join("");
    observeOfferingsOnScroll($("#home-featured-grid"));
  }

  function observeOfferingsOnScroll(container) {
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!scrollRevealObserver) {
      scrollRevealObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      }, { threshold: 0.08, rootMargin: "0px 0px -24px 0px" });
    }
    $$(".offering-card", container).forEach((card) => {
      card.classList.add("scroll-reveal");
      scrollRevealObserver.observe(card);
    });
  }

  function renderOfferings() {
    refreshPropertyAvailability();
    const filtered = getFilteredOfferings();
    const resultsLayout = $("#stay-results-layout");
    resultsLayout.classList.toggle("map-view", resultsViewMode === "map");
    if (resultsViewMode === "map") {
      $("#map-heading-kicker").textContent = "RESULTS MAP";
      if (activeTab === "search") renderStayMap(filtered);
    }
    elements.grid.classList.toggle("list-view", resultsViewMode !== "grid");
    elements.grid.classList.toggle("grid-view", resultsViewMode === "grid");
    $("#stays-title").textContent = searchTerm ? `Stays in ${searchTerm}` : "Stays across the Philippines";
    elements.grid.innerHTML = filtered.map((offering) => renderOfferingCard(offering)).join("");
    observeOfferingsOnScroll(elements.grid);
    $("#results-count").innerHTML = `<strong>${filtered.length}</strong> ${filtered.length === 1 ? "stay" : "stays"}`;
    const arrival = Booking.parseDate(searchCheckin);
    const departure = Booking.parseDate(searchCheckout);
    const monthAndDay = (date) => prettyDate(Booking.toDateString(date), { month: "short", day: "numeric" });
    const tripRange = arrival && departure && arrival.getFullYear() === departure.getFullYear() &&
      arrival.getMonth() === departure.getMonth()
      ? `${new Intl.DateTimeFormat(undefined, { month: "short" }).format(arrival)} ${arrival.getDate()}–${departure.getDate()}`
      : arrival && departure
        ? `${monthAndDay(arrival)}–${monthAndDay(departure)}`
        : stayDates(searchCheckin, searchCheckout);
    $("#results-dates").textContent = `${tripRange} · ${searchGuests} ${searchGuests === 1 ? "guest" : "guests"}`;
    $("#empty-offerings").classList.toggle("hidden", filtered.length > 0);
    if (savedOnly) {
      $("#empty-offerings h3").textContent = state.favorites.length
        ? "No saved places match these filters"
        : "No favorites saved yet";
      $("#empty-offerings p").textContent = state.favorites.length
        ? "Try changing the dates, guest count, or search filters."
        : "Tap the heart on any stay to save it here for later.";
    } else {
      $("#empty-offerings h3").textContent = "No places for those dates";
      $("#empty-offerings p").textContent = "Try a different destination, guest count, or check-in date.";
    }
  }

  function renderPlaceDetails(offering) {
    const container = $("#place-detail-content");
    if (!container || !offering) return;
    if (offering.property) return renderHotelPlaceDetails(offering);
    searchTerm = String(offering.location || "").split(",")[0].trim() || searchTerm;
    const guests = searchGuests;
    const guestLimit = Number(offering.guests) || 1;
    const amenities = (offering.amenities || []).filter(Boolean);
    const fallbackAmenities = [
      ["⌁", "High-speed Wi-Fi"], ["❄", "Air conditioning / Heating"],
      ["♨", "On-site restaurant"], ["P", "Free parking"],
      ["◷", "24-hour front desk"], ["ϟ", "Backup generator"]
    ];
    const galleryImages = Array.from(new Set([offering.image].concat(Array.isArray(offering.images) ? offering.images : []).filter(Boolean))).slice(0, 5);
    lightboxImages = galleryImages;
    const reviewCount = Number(offering.reviews) || 0;
    const rating = Number(offering.rating);

    container.innerHTML = `
      ${stickySearchMarkup()}
      <nav class="place-breadcrumb" aria-label="Breadcrumb">
        <button class="place-back-link" type="button" data-tab-link="search"><span aria-hidden="true">←</span> All stays</button>
        <span aria-hidden="true">›</span><span>Philippines</span><span aria-hidden="true">›</span><span>${escapeHtml(offering.location)}</span>
      </nav>
      <header class="place-heading">
        <div><p class="eyebrow">${escapeHtml(offering.badge || offering.category)}</p><h1 id="place-title">${escapeHtml(offering.name)}</h1>
          <p class="place-location">${escapeHtml(offering.location)}${reviewCount > 0 && Number.isFinite(rating) ? ` <span aria-hidden="true">·</span> <strong>★ ${rating.toFixed(1)}</strong> (${reviewCount} ${reviewCount === 1 ? "review" : "reviews"})` : ""}</p>
        </div>
        <button class="favorite-button place-favorite${state.favorites.includes(offering.id) ? " saved" : ""}" type="button" data-favorite="${escapeHtml(offering.id)}" aria-label="${state.favorites.includes(offering.id) ? "Remove" : "Save"} ${escapeHtml(offering.name)} ${state.favorites.includes(offering.id) ? "from" : "to"} favorites" aria-pressed="${state.favorites.includes(offering.id)}">${state.favorites.includes(offering.id) ? "♥" : "♡"}</button>
      </header>
      ${galleryImages.length > 1
        ? `<div class="hotel-gallery-grid place-detail-gallery" aria-label="Property photos">${galleryImages.map((image, index) => `<button type="button" data-gallery-index="${index}" aria-label="View photo ${index + 1} of ${galleryImages.length}"><img src="${photoUrl(image, 1600)}" alt="${escapeHtml(offeringPhotoAlt(offering))} photo ${index + 1}" loading="${index ? "lazy" : "eager"}"></button>`).join("")}<button type="button" class="hotel-gallery-all" data-gallery-index="0">Show all photos <span aria-hidden="true">↗</span></button></div>`
        : galleryImages.length
          ? `<div class="place-gallery"><button class="place-gallery-photo" type="button" data-gallery-index="0" aria-label="View photo of ${escapeHtml(offering.name)}"><img src="${photoUrl(galleryImages[0], 1400)}" alt="${escapeHtml(offeringPhotoAlt(offering))}"></button><span class="place-gallery-label">${escapeHtml(offering.category)} <span aria-hidden="true">·</span> Philippines</span><button type="button" class="hotel-gallery-all" data-gallery-index="0">Show all photos <span aria-hidden="true">↗</span></button></div>`
          : `<div class="place-gallery place-gallery-empty"><span class="hotel-gallery-placeholder"><span aria-hidden="true">▧</span><small>Property photo not provided</small></span></div>`}
      <nav class="place-section-nav" aria-label="On this page">
        <button type="button" data-place-scroll="place-overview">Overview</button><button type="button" data-place-scroll="place-about">About</button><button type="button" data-place-scroll="place-facilities">Facilities</button><button type="button" data-place-scroll="place-availability">Availability</button><button type="button" data-place-scroll="place-reviews">Reviews</button>
      </nav>
      <div class="place-layout">
        <div class="place-main">
          <section class="place-section" id="place-overview" aria-labelledby="place-highlights-title">
            <div class="place-section-heading"><p class="eyebrow">A GOOD PLACE TO LAND</p><h2 id="place-highlights-title">The highlights</h2></div>
            <div class="place-highlights">
              <article><span aria-hidden="true">⌂</span><div><strong>${escapeHtml(offering.category)}</strong><small>Stay type</small></div></article>
              <article><svg class="place-capacity-icon" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.2"></circle><path d="M5 21v-2a7 7 0 0 1 14 0v2"></path></svg><div><strong>Up to ${guestLimit} ${guestLimit === 1 ? "guest" : "guests"}</strong><small>Guest capacity</small></div></article>
              <article><span aria-hidden="true">▦</span><div><strong>${Number(offering.bedrooms || 1)} bedroom${Number(offering.bedrooms || 1) === 1 ? "" : "s"} · ${Number(offering.bathrooms || 1)} bath${Number(offering.bathrooms || 1) === 1 ? "" : "s"}</strong><small>Property layout</small></div></article>
            </div>
          </section>
          <section class="place-section place-about" id="place-about" aria-labelledby="place-about-title">
            <div class="place-section-heading"><p class="eyebrow">A LITTLE MORE ABOUT IT</p><h2 id="place-about-title">About this place</h2></div>
            <p>${escapeHtml(offering.description || "Contact the property for more information about this stay.")}</p>
            <p class="place-detail-note">Rates and availability shown on Gather are estimates. Please confirm current details directly with the property.</p>
          </section>
          <section class="place-section" id="place-facilities" aria-labelledby="place-facilities-title">
            <div class="place-section-heading"><p class="eyebrow">WHAT'S INCLUDED</p><h2 id="place-facilities-title">Facilities &amp; amenities</h2></div>
            ${amenities.length
              ? `<ul class="place-amenities">${amenities.map((amenity) => `<li><span aria-hidden="true">✓</span>${escapeHtml(amenity)}</li>`).join("")}</ul>`
              : `<p class="place-detail-note amenity-confirm-note">These amenities are not confirmed for this listing. Ask the property whether they are available:</p><ul class="place-amenities">${fallbackAmenities.map(([icon, amenity]) => `<li><span class="amenity-fallback-icon" aria-hidden="true">${icon}</span>${escapeHtml(amenity)}</li>`).join("")}</ul>`}
          </section>
          <section class="place-section place-reviews" id="place-reviews" aria-labelledby="place-reviews-title">
            <div class="place-section-heading"><p class="eyebrow">GUEST EXPERIENCES</p><h2 id="place-reviews-title">Reviews</h2></div>
            ${reviewCount > 0 && Number.isFinite(rating)
              ? `<p class="place-rating-summary"><strong>★ ${rating.toFixed(1)}</strong><span>Based on ${reviewCount} ${reviewCount === 1 ? "Gather review" : "Gather reviews"}</span></p>`
              : `<p class="place-detail-note">There are no Gather reviews for this place yet.</p>`}
          </section>
        </div>
        <aside class="place-booking-card" id="place-availability" aria-labelledby="place-availability-title">
          <p class="eyebrow">PLAN YOUR STAY</p>
          <h2 id="place-availability-title">Check dates &amp; price</h2>
          <p class="place-price"><strong>${money(offering.price)}</strong><span> / night</span></p>
          <div id="place-availability-form">
            <div class="place-date-control" data-date-range-control="place"></div>
            <div class="place-occupancy-control" data-occupancy-control="place"></div>
          </div>
          <div class="place-price-breakdown" aria-live="polite"><span id="place-price-nights">${money(offering.price)} × ${Booking.getNights(searchCheckin, searchCheckout)} nights</span><strong id="place-price-total">Total: ${money(Number(offering.price) * Booking.getNights(searchCheckin, searchCheckout))}</strong></div>
          <p class="place-availability-message" id="place-availability-message" role="status" aria-live="polite"></p>
          <button class="button button-dark place-request-button" id="place-request-booking" type="button" data-request-place-booking="${escapeHtml(offering.id)}">Reserve stay <span aria-hidden="true">→</span></button>
          <p class="place-booking-disclosure">No charge is collected now · Choose a payment preference at checkout.</p>
        </aside>
      </div>
      <div class="place-footer-action"><button type="button" class="place-back-link" data-tab-link="search">Browse more places <span aria-hidden="true">→</span></button></div>
    `;

    renderSearchControls(container);
    syncSearchForms();
    replaceSearchParams();
    updatePlaceAvailability(offering, searchCheckin, searchCheckout, guests);
    $$("[data-place-scroll]", container).forEach((button) => {
      button.addEventListener("click", () => {
        const section = document.getElementById(button.dataset.placeScroll);
        if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  function renderHotelPlaceDetails(offering) {
    const property = offering.property;
    const container = $("#place-detail-content");
    searchTerm = property.city || searchTerm;
    if (propertyDetailMap) {
      propertyDetailMap.remove();
      propertyDetailMap = null;
    }
    const images = Array.from(new Set((property.images || []).concat(property.rooms.flatMap((room) => room.images || [])).filter(Boolean))).slice(0, 5);
    const galleryItems = Array.from({ length: 5 }, (_, index) => images[index] || "");
    lightboxImages = images;
    const rooms = property.rooms.filter((room) => room.is_active !== false);
    const reviews = property.reviews || [];
    const score = Number(property.rating || 0);
    const scoreLabel = score >= 4.8 ? "Exceptional" : score >= 4.5 ? "Wonderful" : score >= 4 ? "Very good" : score >= 3.5 ? "Good" : "Guest score";
    const imageButtons = galleryItems.map((image, index) => image
      ? `<button type="button" data-gallery-index="${index}" aria-label="View photo ${index + 1} of ${images.length}"><img src="${photoUrl(image, 1600)}" alt="${escapeHtml(property.name)} photo ${index + 1}" loading="${index ? "lazy" : "eager"}"></button>`
      : `<div class="hotel-gallery-placeholder"><span aria-hidden="true">▧</span><small>Photo not provided</small></div>`).join("");
    const selectedRoom = rooms.find((room) => room.id === selectedHotelRoomId) || rooms[0];
    selectedHotelRoomId = selectedRoom ? selectedRoom.id : null;
    const renderRoomRow = (room) => {
      const maxGuests = Number(room.max_adults) + Number(room.max_children);
      const inclusions = (room.amenities || []).slice(0, 4).map((amenity) => `<span>${escapeHtml(amenity)}</span>`);
      if (property.freeCancellation) inclusions.push("<span>Free cancellation</span>");
      const roomPhoto = (room.images || []).find(Boolean);
      const roomSelected = selectedRoom && selectedRoom.id === room.id;
      return `<article class="hotel-room-card">
        <div class="hotel-room-photo">${roomPhoto ? `<img src="${photoUrl(roomPhoto, 720)}" alt="${escapeHtml(room.name)}" loading="lazy">` : `<span aria-hidden="true">▧</span><small>Room photo not provided</small>`}</div>
        <div class="hotel-room-information"><h3>${escapeHtml(room.name)}</h3><p>${escapeHtml(room.description || "A room option at this property.")}</p><p class="hotel-room-facts">${escapeHtml(room.bed_type || "Bed details not listed")} · Up to ${maxGuests} guests</p>
        <div class="hotel-room-amenities">${inclusions.length ? inclusions.join("") : `<span>Inclusions not specified</span>`}</div>
        <p class="hotel-inventory-note" data-room-availability="${escapeHtml(room.id)}">Checking availability for your dates…</p></div>
        <div class="hotel-room-rate"><div><strong>${money(room.price_per_night_php)}</strong><small>per room / night</small></div><button type="button" class="button ${roomSelected ? "button-dark" : "button-outline"}" data-select-room="${escapeHtml(room.id)}" data-property-id="${escapeHtml(property.id)}" aria-pressed="${roomSelected}">${roomSelected ? "Selected" : "Select room"}</button></div>
      </article>`;
    };
    const roomRows = rooms.length
      ? `${rooms.slice(0, 3).map(renderRoomRow).join("")}${rooms.length > 3 ? `<details class="hotel-more-rooms"><summary>More room options (${rooms.length - 3})</summary><div class="hotel-room-list">${rooms.slice(3).map(renderRoomRow).join("")}</div></details>` : ""}`
      : `<p class="place-detail-note">Room inventory is not set up for this property yet.</p>`;
    const reviewMarkup = reviews.length ? reviews.map((review) => `<article class="hotel-review-card"><strong>${escapeHtml(review.reviewer_name || "Guest")} · ★ ${Number(review.rating).toFixed(1)}</strong>${review.is_verified ? `<span class="hotel-success">✓ Verified stay</span>` : ""}<div class="hotel-review-scores">${[["Cleanliness", review.cleanliness_score], ["Location", review.location_score], ["Value", review.value_score], ["Service", review.service_score]].filter(([, value]) => value != null && Number.isFinite(Number(value))).map(([label, value]) => `<span>${label} <strong>${Number(value).toFixed(1)}</strong></span>`).join("")}</div><p>${escapeHtml(review.comment)}</p></article>`).join("") : `<p class="place-detail-note">No published guest reviews yet. Sample reviews are not displayed as verified feedback.</p>`;
    const eligibleReview = currentUser && state.bookings.find((booking) =>
      booking.propertyId === property.id && booking.accountId === currentUser.id &&
      booking.status === "confirmed" && booking.checkout < today
    );
    const nights = Math.max(1, Booking.getNights(searchCheckin, searchCheckout));
    const receipt = selectedRoom ? Booking.calculateHotelPrice({
      nightlyRate: selectedRoom.price_per_night_php, nights, rooms: searchRooms, includeVat: true, promoCode: ""
    }) : null;
    const amenityIcons = { "Free Wi-Fi": "⌁", "High-speed Wi-Fi": "⌁", "Air Conditioning": "❄", "Heating": "♨", "On-site restaurant": "🍽", "Free parking": "▣", "Free Parking": "▣", "24-hour front desk": "◷", "Backup Generator": "⚡", "Swimming Pool": "◉", "Spa": "✳", "Beachfront": "⌁", "Free Breakfast": "☕" };
    const amenities = (property.amenities || []).filter(Boolean);
    container.innerHTML = `
      ${stickySearchMarkup()}
      <nav class="place-breadcrumb" aria-label="Breadcrumb"><button class="place-back-link" type="button" data-tab-link="search"><span aria-hidden="true">←</span> All stays</button><span aria-hidden="true">›</span><span>${escapeHtml(property.region)}</span><span aria-hidden="true">›</span><span>${escapeHtml(property.city)}</span></nav>
      <header class="hotel-place-heading"><div><p class="eyebrow">${escapeHtml(property.type)}${property.starRating ? ` · ${Number(property.starRating)} star` : ""}</p><h1 id="place-title">${escapeHtml(property.name)}</h1><p>${escapeHtml(property.address)}, ${escapeHtml(property.city)}, ${escapeHtml(property.province)}</p></div><button class="favorite-button place-favorite${state.favorites.includes(offering.id) ? " saved" : ""}" type="button" data-favorite="${escapeHtml(offering.id)}" aria-label="Save ${escapeHtml(property.name)}" aria-pressed="${state.favorites.includes(offering.id)}">${state.favorites.includes(offering.id) ? "♥" : "♡"}</button></header>
      <div class="hotel-gallery-grid" aria-label="Property photos">${imageButtons}${images.length ? `<button type="button" class="hotel-gallery-all" data-gallery-index="0">Show all photos <span aria-hidden="true">↗</span></button>` : ""}</div>
      <nav class="hotel-section-nav" aria-label="Property details"><button type="button" data-hotel-scroll="place-about">Overview</button><button type="button" data-hotel-scroll="place-availability">Rooms</button><button type="button" data-hotel-scroll="place-reviews">Reviews</button><button type="button" data-hotel-scroll="place-house-rules">House rules</button></nav>
      ${property.isSample ? `<p class="hotel-sample-disclaimer">Demo listing: property, address, rates, photos, and inventory are sample content, not a real reservation offer.</p>` : ""}
      <div class="hotel-details-grid"><div class="hotel-details-main">
        <section class="hotel-section" id="place-about"><div class="hotel-section-heading"><div><p class="eyebrow">THE STAY</p><h2>Overview</h2></div>${reviews.length ? `<span class="hotel-score">${score.toFixed(1)}<small>/ 5</small></span>` : `<span class="hotel-score hotel-score-empty">New</span>`}</div><p>${escapeHtml(property.description || "Contact the property for more details.")}</p><p class="place-detail-note">${reviews.length ? `${scoreLabel} · ${reviews.length} published review${reviews.length === 1 ? "" : "s"}` : "No guest rating yet."}</p><h3 class="hotel-amenity-heading">Key amenities</h3>${amenities.length ? `<ul class="hotel-amenity-grid">${amenities.slice(0, 6).map((amenity) => `<li><span aria-hidden="true">${escapeHtml(amenityIcons[amenity] || "✓")}</span>${escapeHtml(amenity)}</li>`).join("")}</ul>${amenities.length > 6 ? `<button type="button" class="button button-outline" aria-haspopup="dialog" data-show-all-amenities="${escapeHtml(property.id)}">Show all amenities (${amenities.length})</button>` : ""}` : `<p class="place-detail-note">Amenities have not been listed yet.</p>`}</section>
        <section class="hotel-section" id="place-availability"><div class="hotel-section-heading"><div><p class="eyebrow">ROOM OPTIONS</p><h2>Select Your Room</h2></div><span class="hotel-date-note">${escapeHtml(stayDates(searchCheckin, searchCheckout))}</span></div><p class="place-detail-note">${searchGuests} guests · ${searchRooms} room${searchRooms === 1 ? "" : "s"}. Room availability is checked for your selected dates and again when you submit a request.</p><div class="hotel-room-list">${roomRows}</div></section>
        <section class="hotel-section" id="place-reviews"><div class="hotel-section-heading"><div><p class="eyebrow">GUEST EXPERIENCES</p><h2>Guest reviews</h2></div>${eligibleReview ? `<button type="button" class="button button-outline" data-write-review="${escapeHtml(eligibleReview.id)}">Write a review</button>` : ""}</div><div class="hotel-review-list">${reviewMarkup}</div></section>
        <section class="hotel-section" id="place-house-rules"><h2>House rules</h2><div class="hotel-house-rules"><p><strong>Check-in</strong><span>${escapeHtml(displayTime(property.checkInTime, "Time not listed"))}</span></p><p><strong>Check-out</strong><span>${escapeHtml(displayTime(property.checkOutTime, "Time not listed"))}</span></p><p><strong>Cancellation</strong><span>${escapeHtml(property.cancellationPolicy || "Contact the property for its cancellation terms.")}</span></p></div></section>
      </div>
      <aside class="hotel-booking-card" id="hotel-booking-card"><p class="eyebrow">YOUR PHILIPPINE STAY</p><h2>${selectedRoom ? escapeHtml(selectedRoom.name) : "Choose a room"}</h2><p class="hotel-starting-rate"><strong id="hotel-selected-rate">${selectedRoom ? `${money(selectedRoom.price_per_night_php)} / room / night` : "Rates not listed"}</strong></p>
        <div class="hotel-estimate-lines" id="hotel-booking-breakdown">${receipt ? `<div class="receipt-row"><span>${money(selectedRoom.price_per_night_php)} × ${nights} nights × ${searchRooms} room${searchRooms === 1 ? "" : "s"}</span><strong>${money(receipt.base)}</strong></div>${receipt.vat ? `<div class="receipt-row"><span>Estimated taxes &amp; service fees</span><strong>${money(receipt.vat)}</strong></div>` : ""}<div class="receipt-row total"><span>Total in PHP · estimate</span><strong>${money(receipt.total)}</strong></div>` : ""}</div>
        <div class="hotel-policy-list"><span><strong>Check-in</strong> ${escapeHtml(displayTime(property.checkInTime, "Time not listed"))}</span><span><strong>Check-out</strong> ${escapeHtml(displayTime(property.checkOutTime, "Time not listed"))}</span><span><strong>Payment options</strong> ${(property.paymentMethods || []).map((method) => escapeHtml(({ gcash: "GCash (mock)", maya: "Maya (mock)", card: "Card (mock)", pay_at_property: "Pay at property" })[method] || method)).join(", ")}</span></div>
        ${selectedRoom ? `<button type="button" class="button button-primary hotel-reserve-button" data-book-room="${escapeHtml(selectedRoom.id)}" data-property-id="${escapeHtml(property.id)}">Reserve now <span aria-hidden="true">→</span></button>` : ""}
        <p class="hotel-confirmation-note">Request pending until the host accepts. Payment choices are recorded for the request only; Gather does not process payments.</p>
      </aside></div>
      ${selectedRoom ? `<div class="mobile-booking-bar"><span><strong>${money(selectedRoom.price_per_night_php)}</strong><small> / room / night · estimate</small></span><button type="button" class="button button-primary" data-book-room="${escapeHtml(selectedRoom.id)}" data-property-id="${escapeHtml(property.id)}">Reserve now</button></div>` : ""}
      <div class="place-footer-action"><button type="button" class="place-back-link" data-tab-link="search">Browse more places <span aria-hidden="true">→</span></button></div>`;
    renderSearchControls(container);
    syncSearchForms();
    replaceSearchParams();
    $('[data-search-field="destination"]', container).value = property.city;
    $$("[data-place-scroll]", container).forEach((button) => {
      button.addEventListener("click", () => {
        const section = document.getElementById(button.dataset.placeScroll);
        if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    $$("[data-hotel-scroll]", container).forEach((button) => {
      button.addEventListener("click", () => {
        const section = document.getElementById(button.dataset.hotelScroll);
        if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    rooms.forEach((room) => {
      GatherData.getRoomAvailability(room.id, searchCheckin, searchCheckout).then((available) => {
        const label = $$("[data-room-availability]", container).find((element) => element.dataset.roomAvailability === room.id);
        if (!label || !label.isConnected) return;
        label.textContent = available === 0 ? "No rooms available for these dates" : available <= 2 ? `Only ${available} room${available === 1 ? "" : "s"} left for these dates` : `${available} rooms available for these dates`;
        label.classList.toggle("is-low", available > 0 && available <= 2);
      }).catch((error) => {
        console.error("Could not load room availability for the selected dates.", error);
        const label = $$("[data-room-availability]", container).find((element) => element.dataset.roomAvailability === room.id);
        if (label && label.isConnected) label.textContent = "Confirm room availability when you reserve.";
      });
    });
  }

  function initializePropertyDetailMap(property) {
    const mapElement = $("#property-detail-map");
    if (!mapElement) return;
    const hasLocation = property.latitude !== null && property.latitude !== undefined &&
      property.longitude !== null && property.longitude !== undefined &&
      Number.isFinite(Number(property.latitude)) && Number.isFinite(Number(property.longitude));
    if (!hasLocation) {
      mapElement.textContent = "A map location has not been added for this property.";
      return;
    }
    if (!window.L) {
      mapElement.textContent = "The map needs an internet connection to load.";
      return;
    }
    const center = [Number(property.latitude), Number(property.longitude)];
    propertyDetailMap = window.L.map(mapElement, { scrollWheelZoom: false, minZoom: 5, maxZoom: 16 }).setView(center, 13);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(propertyDetailMap);
    window.L.marker(center).addTo(propertyDetailMap).bindPopup(escapeHtml(property.name));
    window.setTimeout(() => propertyDetailMap && propertyDetailMap.invalidateSize(), 0);
  }

  function selectHotelRoom(propertyId, roomId) {
    const offering = state.offerings.find((item) => item.propertyId === propertyId);
    const property = offering && offering.property;
    const room = property && property.rooms.find((item) => item.id === roomId);
    if (!room || !offering) return;
    selectedHotelRoomId = room.id;
    $$(".hotel-room-card").forEach((card) => {
      const button = $("[data-select-room]", card);
      const selected = button && button.dataset.selectRoom === room.id;
      card.classList.toggle("selected", Boolean(selected));
      if (button) {
        button.classList.toggle("button-dark", Boolean(selected));
        button.classList.toggle("button-outline", !selected);
        button.setAttribute("aria-pressed", String(Boolean(selected)));
        button.textContent = selected ? "Selected" : "Select room";
      }
    });
    const nights = Math.max(1, Booking.getNights(searchCheckin, searchCheckout));
    const receipt = Booking.calculateHotelPrice({
      nightlyRate: room.price_per_night_php, nights, rooms: searchRooms, includeVat: true, promoCode: ""
    });
    $("#hotel-booking-card h2").textContent = room.name;
    $("#hotel-selected-rate").textContent = `${money(room.price_per_night_php)} / room / night`;
    $("#hotel-booking-breakdown").innerHTML = `<div class="receipt-row"><span>${money(room.price_per_night_php)} × ${nights} nights × ${searchRooms} room${searchRooms === 1 ? "" : "s"}</span><strong>${money(receipt.base)}</strong></div>${receipt.vat ? `<div class="receipt-row"><span>Estimated taxes &amp; service fees</span><strong>${money(receipt.vat)}</strong></div>` : ""}<div class="receipt-row total"><span>Total in PHP · estimate</span><strong>${money(receipt.total)}</strong></div>`;
    $$("[data-book-room]", $("#hotel-booking-card")).forEach((button) => { button.dataset.bookRoom = room.id; });
    $$(".mobile-booking-bar [data-book-room]").forEach((button) => {
      button.dataset.bookRoom = room.id;
      $("strong", button.previousElementSibling).textContent = money(room.price_per_night_php);
    });
  }

  function showLightbox(index) {
    if (!lightboxImages.length) return;
    lightboxIndex = (index + lightboxImages.length) % lightboxImages.length;
    $("#lightbox-image").src = photoUrl(lightboxImages[lightboxIndex], 1800);
    $("#lightbox-image").alt = `Property photo ${lightboxIndex + 1} of ${lightboxImages.length}`;
    $("#lightbox-caption").textContent = `${lightboxIndex + 1} of ${lightboxImages.length}`;
    $("#property-lightbox").classList.remove("hidden");
    $("#property-lightbox").setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  function closeLightbox() {
    $("#property-lightbox").classList.add("hidden");
    $("#property-lightbox").setAttribute("aria-hidden", "true");
    if (elements.modal.classList.contains("hidden")) document.body.classList.remove("modal-open");
  }

  function openReviewForm(bookingId) {
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (!booking || !booking.propertyId || !currentUser || booking.accountId !== currentUser.id || booking.status !== "confirmed" || booking.checkout >= today) return;
    elements.modal.classList.remove("auth-backdrop", "auth-modal");
    elements.modalContent.innerHTML = `<div class="modal-heading"><span class="modal-kicker">VERIFIED COMPLETED STAY</span><h2 id="modal-title">Share your <em>experience.</em></h2><p>Your review will be held for moderation before it appears publicly.</p></div><form class="offering-form" id="hotel-review-form" data-booking-id="${escapeHtml(booking.id)}">
      <label>Overall rating<select name="rating" required>${[5,4,3,2,1].map((score) => `<option value="${score}">${score} out of 5</option>`).join("")}</select></label>
      <div class="form-grid">${[["cleanliness","Cleanliness"],["location","Location"],["value","Value"],["service","Service"]].map(([key,label]) => `<label>${label}<select name="${key}" required>${[5,4,3,2,1].map((score) => `<option value="${score}">${score} / 5</option>`).join("")}</select></label>`).join("")}</div>
      <label>Your review<textarea name="comment" rows="4" minlength="10" maxlength="2000" required></textarea></label><p class="form-error hidden" id="hotel-review-error" role="alert"></p><div class="confirm-row"><span class="form-hint">Only the guest who booked this completed stay can submit its review.</span><button class="button button-primary" type="submit">Submit review</button></div>
    </form>`;
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  async function openHotelCheckout(offeringId, roomId) {
    const offering = state.offerings.find((item) => item.id === offeringId);
    const room = offering && offering.property && offering.property.rooms.find((item) => item.id === roomId);
    if (!offering || !room) return;
    if (!currentUser || currentUser.isAnonymous) {
      pendingHotelRoomId = roomId;
      openAuthModal("signup", "guest", { type: "booking", offeringId });
      return;
    }
    try {
      const available = await GatherData.checkRoomAvailability(room.id, searchCheckin, searchCheckout, searchRooms);
      if (!available) {
        showToast("That room is not available for the selected dates or room count.");
        return;
      }
    } catch (error) {
      console.error("Could not check room availability.", error);
      showToast(`Could not check room availability: ${error.message}`);
      return;
    }
    activeOfferingId = offeringId;
    const methods = offering.property.paymentMethods || ["gcash", "maya", "card", "pay_at_property"];
    const labels = { gcash: "GCash", maya: "Maya", card: "Card", pay_at_property: "Pay at Property" };
    const initialPaymentMethod = methods.includes("pay_at_property") ? "pay_at_property" : methods[0];
    const nights = Booking.getNights(searchCheckin, searchCheckout);
    const initialTotal = Number(room.price_per_night_php) * nights * searchRooms;
    elements.modal.classList.remove("auth-backdrop", "auth-modal");
    elements.modalContent.innerHTML = `
      <div class="checkout-compact-header"><div><span class="modal-kicker">${escapeHtml(offering.property.isSample ? "DEMO PROPERTY" : "ROOM BOOKING")}</span><h2 id="modal-title">${escapeHtml(offering.name)}</h2><p id="hotel-checkout-header-dates">${escapeHtml(stayDates(searchCheckin, searchCheckout))} · ${searchGuests} guests · ${escapeHtml(room.name)}</p></div><strong id="hotel-checkout-header-total">${money(initialTotal)}</strong></div>
      <form class="hotel-checkout" id="hotel-checkout-form" data-offering-id="${escapeHtml(offeringId)}" data-room-id="${escapeHtml(roomId)}">
        <div class="hotel-checkout-main">
          <section class="hotel-checkout-card"><h3>Dates &amp; guests</h3><div class="checkout-quick-fields"><label>Check in<input name="checkin" type="date" min="${minDate}" value="${escapeHtml(searchCheckin)}" required></label><label>Check out<input name="checkout" type="date" min="${escapeHtml(Booking.addDays(searchCheckin, 1))}" value="${escapeHtml(searchCheckout)}" required></label><label>Guests<input name="guests" type="number" min="1" max="${(Number(room.max_adults) + Number(room.max_children)) * Number(room.total_inventory)}" value="${searchGuests}" required></label><label>Rooms<input name="rooms" type="number" min="1" max="${Number(room.total_inventory)}" value="${searchRooms}" required></label></div></section>
          <section class="hotel-checkout-card"><h3>Your details</h3><div class="signed-in-details"><span class="profile-dot">${escapeHtml((currentUser.name || "G").charAt(0).toUpperCase())}</span><div><strong>${escapeHtml(currentUser.name || "Gather guest")}</strong><span>${escapeHtml(currentUser.email || "")}</span></div><small>Signed-in guest</small></div><input type="hidden" name="guestName" value="${escapeHtml(currentUser.name || "")}"><input type="hidden" name="guestEmail" value="${escapeHtml(currentUser.email || "")}"><label>Mobile number (+63)<input name="guestPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+639171234567" value="${escapeHtml(currentUser.phone || "")}" pattern="\\+639[0-9]{9}" required></label></section>
          <section class="hotel-checkout-card"><h3>Payment &amp; promo</h3><div class="payment-method-grid">${methods.map((method) => `<label class="payment-choice"><input type="radio" name="paymentMethod" value="${escapeHtml(method)}"${method === initialPaymentMethod ? " checked" : ""} required><span>${escapeHtml(labels[method] || method)}</span></label>`).join("")}</div><label class="wallet-reference" id="wallet-reference-label" hidden>Mock e-wallet reference<input name="paymentReference" type="text" minlength="4" maxlength="32" pattern="[A-Za-z0-9-]{4,32}" placeholder="Example: GC-123456" autocomplete="off"></label><details class="checkout-optional"><summary>+ Add promo code (e.g. PINAS10)</summary><label>Promo code<input type="text" name="promoCode" maxlength="30" autocomplete="off" placeholder="PINAS10 or STAYCATION500"></label><p class="form-error hidden" id="hotel-promo-error" role="status"></p></details><details class="checkout-optional"><summary>+ Add a note for your host</summary><label>Note for your host<textarea name="specialRequests" rows="2" maxlength="1000" placeholder="Optional"></textarea></label></details><p class="form-hint">Payment selection is a demo preference only. No card or wallet is charged; the request stays pending until the host reviews it.</p></section>
        </div>
        <aside class="hotel-receipt"><h3>Price breakdown</h3><p class="form-hint" id="hotel-receipt-description">${escapeHtml(stayDates(searchCheckin, searchCheckout))} · ${escapeHtml(room.name)}</p><div id="hotel-receipt-lines"></div><p class="loyalty-points-preview" id="loyalty-points-preview" role="status"></p><div class="receipt-controls"><label><input type="checkbox" name="includeVat" checked> Include 12% VAT / service estimate</label></div><p class="form-error hidden" id="hotel-checkout-error" role="alert"></p></aside>
      </form>`;
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    $(".modal", elements.modal).classList.add("checkout-modal");
    const checkoutFooter = $("#modal-sticky-footer");
    checkoutFooter.innerHTML = `<span>Demo payment only · No charge is processed.</span><button class="button button-primary" id="hotel-sticky-confirm" type="submit" form="hotel-checkout-form">Confirm Booking (${money(initialTotal)}) <span aria-hidden="true">→</span></button>`;
    checkoutFooter.hidden = false;
    const walletReference = $("#wallet-reference-label");
    const walletReferenceInput = $("#hotel-checkout-form").elements.paymentReference;
    const needsWalletReference = ["gcash", "maya"].includes(initialPaymentMethod);
    walletReference.hidden = !needsWalletReference;
    walletReferenceInput.required = needsWalletReference;
    updateHotelReceipt($("#hotel-checkout-form"));
  }

  function updateHotelReceipt(form) {
    if (!form) return;
    const offering = state.offerings.find((item) => item.id === form.dataset.offeringId);
    const room = offering && offering.property.rooms.find((item) => item.id === form.dataset.roomId);
    if (!room) return;
    const data = new FormData(form);
    const nights = Booking.getNights(data.get("checkin"), data.get("checkout"));
    const rooms = Number(data.get("rooms") || 1);
    const guests = Number(data.get("guests") || 1);
    let total;
    let promoError = "";
    try {
      total = Booking.calculateHotelPrice({
        nightlyRate: room.price_per_night_php, nights, rooms,
        includeVat: data.get("includeVat") === "on", promoCode: data.get("promoCode")
      });
    } catch (error) {
      promoError = error.message;
      const base = Number(room.price_per_night_php) * Math.max(0, nights) * rooms;
      const vat = data.get("includeVat") === "on" ? Math.round(base * 0.12) : 0;
      total = { base, vat, discount: 0, total: base + vat };
    }
    const promoErrorElement = $("#hotel-promo-error");
    promoErrorElement.textContent = promoError;
    promoErrorElement.classList.toggle("hidden", !promoError);
    if (promoError) promoErrorElement.closest("details").open = true;
    $("#hotel-receipt-lines").innerHTML = `<div class="receipt-row"><span>${money(room.price_per_night_php)} × ${nights} nights × ${rooms} room${rooms === 1 ? "" : "s"}</span><strong>${money(total.base)}</strong></div>${total.vat ? `<div class="receipt-row"><span>12% VAT / service estimate</span><strong>${money(total.vat)}</strong></div>` : ""}${total.discount ? `<div class="receipt-row"><span>Promo ${escapeHtml(total.promoCode)}</span><strong>−${money(total.discount)}</strong></div>` : ""}<div class="receipt-row total"><span>Estimated total</span><strong>${money(total.total)}</strong></div>`;
    $("#loyalty-points-preview").textContent = `Estimated ${Math.floor(total.total / 100)} Gather points · preview only (1 point per ₱100 of final total)`;
    $("#hotel-checkout-header-dates").textContent = `${stayDates(data.get("checkin"), data.get("checkout"))} · ${guests} guests · ${room.name}`;
    $("#hotel-checkout-header-total").textContent = money(total.total);
    $("#hotel-sticky-confirm").innerHTML = `Confirm Booking (${money(total.total)}) <span aria-hidden="true">→</span>`;
    const checkin = form.elements.checkin;
    const checkout = form.elements.checkout;
    checkout.min = Booking.addDays(checkin.value, 1);
  }

  async function submitHotelCheckout(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const error = $("#hotel-checkout-error");
    const button = $("#hotel-sticky-confirm");
    error.classList.add("hidden");
    let guestPhone;
    let price;
    try {
      guestPhone = Booking.validatePhilippineMobile(data.get("guestPhone"));
      price = Booking.calculateHotelPrice({
        nightlyRate: Number(state.offerings.find((item) => item.id === form.dataset.offeringId).property.rooms.find((item) => item.id === form.dataset.roomId).price_per_night_php),
        nights: Booking.getNights(data.get("checkin"), data.get("checkout")),
        rooms: Number(data.get("rooms")),
        includeVat: data.get("includeVat") === "on",
        promoCode: data.get("promoCode")
      });
    } catch (caught) {
      error.textContent = caught.message;
      error.classList.remove("hidden");
      return;
    }
    const paymentMethod = String(data.get("paymentMethod") || "");
    const paymentReference = String(data.get("paymentReference") || "").trim();
    if (["gcash", "maya"].includes(paymentMethod) && !/^[A-Za-z0-9-]{4,32}$/.test(paymentReference)) {
      error.textContent = "Enter a 4–32 character mock reference for your e-wallet selection.";
      error.classList.remove("hidden");
      return;
    }
    const offering = state.offerings.find((item) => item.id === form.dataset.offeringId);
    const room = offering.property.rooms.find((item) => item.id === form.dataset.roomId);
    if (Number(data.get("guests")) > (Number(room.max_adults) + Number(room.max_children)) * Number(data.get("rooms"))) {
      error.textContent = "The selected room count cannot accommodate that many guests.";
      error.classList.remove("hidden");
      return;
    }
    button.disabled = true;
    try {
      const booking = await GatherData.createPropertyBooking({
        roomId: room.id, checkin: data.get("checkin"), checkout: data.get("checkout"),
        guests: Number(data.get("guests")), rooms: Number(data.get("rooms")),
        guestName: String(data.get("guestName")).trim(), guestPhone,
        specialRequests: String(data.get("specialRequests") || "").trim(),
        paymentMethod, paymentReference: ["gcash", "maya"].includes(paymentMethod) ? paymentReference : "",
        includeVat: data.get("includeVat") === "on", promoCode: price.promoCode
      });
      Object.assign(booking, {
        offeringId: offering.id, offeringName: offering.name, location: offering.location,
        image: offering.image, category: offering.category, roomName: room.name,
        propertyAddress: offering.property.address, status: booking.status || "pending"
      });
      closeModal();
      state.bookings.push(booking);
      voucherBookingId = booking.id;
      navigate("voucher");
      refreshSharedData().catch((refreshError) => {
        console.error("Hotel booking request was saved, but shared data could not be refreshed.", refreshError);
        showToast(`Request saved, but refresh failed: ${refreshError.message}`);
      });
      if (GatherEmailNotifications.isConfigured()) {
        GatherEmailNotifications.sendGuestVoucher(booking).catch((emailError) => {
          console.error("Could not send the guest voucher email.", emailError);
          showToast("Request saved, but the guest voucher email could not be sent.");
        });
      } else {
        sendGuestBookingEmail(booking.id, "request_received");
      }
      if (!offering.property.isSample) {
        GatherData.sendBookingUpdate(booking.id, "host_new_booking").catch((emailError) => {
          console.error("Could not send the host booking alert.", emailError);
          showToast("Request saved, but the host email alert could not be sent.");
        });
      }
      showToast("Booking request saved. It is not confirmed until the property accepts it.");
    } catch (caught) {
      error.textContent = caught.message;
      error.classList.remove("hidden");
      button.disabled = false;
    }
  }

  function renderVoucher() {
    const booking = state.bookings.find((item) => item.id === voucherBookingId);
    const content = $("#voucher-content");
    if (!content) return;
    if (!booking) {
      content.innerHTML = `<div class="voucher-card"><p class="eyebrow">GATHER BOOKING</p><h1>Voucher not found</h1><p>Open a booking from your trips to view its details.</p><button type="button" class="button button-primary" data-tab-link="bookings">View my bookings</button></div>`;
      return;
    }
    const status = booking.status === "confirmed" ? "Accepted by host" : booking.status === "cancelled" ? "Cancelled" : "Request pending";
    const propertyOffering = state.offerings.find((item) => item.propertyId === booking.propertyId);
    const room = propertyOffering && propertyOffering.property && propertyOffering.property.rooms.find((item) => item.id === booking.roomId);
    content.innerHTML = `<article class="voucher-card"><p class="eyebrow">GATHER · PHILIPPINE STAY REQUEST</p><span class="voucher-reference">${escapeHtml(bookingReference(booking))}</span><h1 id="voucher-title">${escapeHtml(booking.offeringName)}</h1><p>${escapeHtml(booking.location || "")}</p><span class="hotel-badge">${escapeHtml(status)}</span><p class="place-detail-note">This is a Gather booking request, not a property-issued confirmation. Contact the property directly to verify your reservation, room, and payment terms.</p><div class="voucher-details"><div><small>Guest</small><strong>${escapeHtml(booking.name || currentUser && currentUser.name || "")}</strong></div><div><small>Room</small><strong>${escapeHtml(booking.roomName || room && room.name || "Room details in booking")}</strong></div><div><small>Check-in</small><strong>${escapeHtml(prettyDate(booking.checkin))}</strong></div><div><small>Check-out</small><strong>${escapeHtml(prettyDate(booking.checkout))}</strong></div><div><small>Guests / rooms</small><strong>${Number(booking.guestsCount || booking.guests)} guests · ${Number(booking.roomsCount || 1)} room(s)</strong></div><div><small>Payment selection</small><strong>${escapeHtml(({ gcash: "GCash (mock)", maya: "Maya (mock)", card: "Card (mock)", pay_at_property: "Pay at property" })[booking.paymentMethod] || "Not recorded")}</strong></div><div><small>Estimated total</small><strong>${money(booking.totalPrice || booking.total)}</strong></div><div><small>Discount</small><strong>${booking.discount ? `−${money(booking.discount)}` : "None"}</strong></div><div><small>Price includes</small><strong>${money(booking.basePrice || booking.total)} base · ${money(booking.vat || 0)} estimated VAT</strong></div></div><div class="voucher-actions"><button type="button" class="button button-primary" data-print-voucher>Print voucher</button><button type="button" class="button button-outline" data-tab-link="bookings">My bookings</button></div></article>`;
  }

  function highlightOfferingCard(offeringId) {
    const reveal = () => {
      const card = $$("[data-offering-card]").find((item) => item.dataset.offeringCard === offeringId);
      if (!card) return;
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("map-highlighted");
      window.setTimeout(() => card.classList.remove("map-highlighted"), 2200);
    };
    if ($("#stay-results-layout").classList.contains("map-expanded")) {
      setMapExpanded(false);
      window.setTimeout(reveal, 280);
    } else {
      reveal();
    }
  }

  function renderStayMap(offerings) {
    const status = $("#map-status");
    const mapElement = $("#stay-map");
    if (!window.L) {
      status.textContent = "The map needs an internet connection to load.";
      mapElement.textContent = "Connect to the internet to view the map and its available stays.";
      return;
    }
    if (!stayMap) {
      mapElement.textContent = "";
      stayMap = window.L.map(mapElement, {
        scrollWheelZoom: false,
        minZoom: 5,
        maxZoom: 15,
        maxBounds: philippinesBounds,
        maxBoundsViscosity: 1
      });
      const tiles = window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        minZoom: 5,
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(stayMap);
      tiles.on("tileerror", () => { status.textContent = "Map tiles could not load. Check your internet connection."; });
      stayMap.on("zoomend", refreshMapMarkerPresentation);
      stayMap.setView([12.5, 122], 5);
      loadCountryBoundary();
    }
    const mapped = offerings.filter((offering) =>
      Number.isFinite(Number(offering.latitude)) && Number(offering.latitude) >= 4 && Number(offering.latitude) <= 22 &&
      Number.isFinite(Number(offering.longitude)) && Number(offering.longitude) >= 115 && Number(offering.longitude) <= 128
    );
    const visibleIds = new Set(mapped.map((offering) => offering.id));
    stayMarkers.forEach((marker, id) => {
      if (!visibleIds.has(id)) {
        stayMap.removeLayer(marker);
        stayMarkers.delete(id);
      }
    });
    mapped.forEach((offering) => {
      let marker = stayMarkers.get(offering.id);
      if (!marker) {
        marker = window.L.marker([Number(offering.latitude), Number(offering.longitude)]).addTo(stayMap);
        marker.on("click", () => highlightOfferingCard(offering.id));
        marker.on("mouseover", () => {
          window.clearTimeout(mapPopupCloseTimer);
          marker.openPopup();
        });
        marker.on("mouseout", () => {
          mapPopupCloseTimer = window.setTimeout(() => marker.closePopup(), 180);
        });
        stayMarkers.set(offering.id, marker);
      } else {
        marker.setLatLng([Number(offering.latitude), Number(offering.longitude)]);
      }
      marker.options.title = `${offering.name}, ${money(offering.price)} per night`;
      marker.options.alt = `${offering.name}, ${offering.location}`;
    });
    mappedMapOfferings = mapped;
    refreshMapMarkerPresentation();
    const focusKey = searchTerm.trim().toLowerCase();
    if (focusKey !== mapFocusSearchKey) {
      mapFocusSearchKey = focusKey;
      focusStayMap(mapped);
    }
    status.textContent = mapped.length === offerings.length
      ? `${mapped.length} ${mapped.length === 1 ? "stay" : "stays"} on the map`
      : `${mapped.length} of ${offerings.length} stays mapped`;
    window.requestAnimationFrame(() => stayMap.invalidateSize());
  }

  function focusStayMap(offerings) {
    if (!stayMap) return;
    const query = searchTerm.trim().toLowerCase();
    const destination = mapDestinationCenters.find((item) => item.terms.some((term) => query.includes(term)));
    if (destination) {
      stayMap.setView(destination.center, 13);
      return;
    }
    const locations = offerings
      .filter((offering) => Number.isFinite(Number(offering.latitude)) && Number.isFinite(Number(offering.longitude)))
      .map((offering) => [Number(offering.latitude), Number(offering.longitude)]);
    if (locations.length === 1) {
      stayMap.setView(locations[0], 13);
    } else if (locations.length > 1) {
      stayMap.fitBounds(window.L.latLngBounds(locations).pad(0.12), { maxZoom: 12 });
    } else {
      fitCountryBounds();
    }
  }

  async function loadCountryBoundary() {
    try {
      const response = await fetch("./philippines-border.geojson");
      if (!response.ok) throw new Error(`Boundary data request failed (${response.status}).`);
      const boundary = await response.json();
      countryBoundary = window.L.geoJSON(boundary, {
        interactive: false,
        smoothFactor: 0,
        renderer: window.L.canvas({ padding: 0.5 }),
        style: { color: "#588a69", weight: 2, opacity: 0.78, fillColor: "#b7d5b5", fillOpacity: 0.12, lineCap: "round", lineJoin: "round" }
      }).addTo(stayMap);
      const bounds = countryBoundary.getBounds();
      if (!bounds.isValid()) throw new Error("The Philippines boundary data has no valid coordinates.");
      const southWest = window.L.latLng(-20, 88);
      const northWest = window.L.latLng(45, 88);
      const northEast = window.L.latLng(45, 155);
      const southEast = window.L.latLng(-20, 155);
      const outerRing = [southWest, northWest, northEast, southEast, southWest];
      const islandRings = boundary.features[0].geometry.coordinates.map((polygon) =>
        polygon[0].map(([longitude, latitude]) => [latitude, longitude])
      );
      window.L.polygon([outerRing, ...islandRings], {
        smoothFactor: 0,
        stroke: false,
        fillColor: "#cfe7eb",
        fillOpacity: 1,
        fillRule: "evenodd",
        interactive: false
      }).addTo(stayMap);
      countryBoundary.bringToFront();
      stayMap.setMaxBounds(bounds.pad(0.09));
      if (!searchTerm.trim()) fitCountryBounds();
    } catch (error) {
      console.error("Could not load the Philippines map boundary.", error);
      $("#map-status").textContent = "Philippines outline unavailable.";
    }
  }

  function refreshMapMarkerPresentation() {
    if (!stayMap) return;
    const groups = [];
    mappedMapOfferings.forEach((offering) => {
      const marker = stayMarkers.get(offering.id);
      if (!marker) return;
      const point = stayMap.latLngToContainerPoint([Number(offering.latitude), Number(offering.longitude)]);
      let group = groups.find((candidate) =>
        candidate.some((item) => point.distanceTo(item.point) < 70)
      );
      if (!group) {
        group = [];
        groups.push(group);
      }
      group.push({ offering, marker, point });
    });
    const visibleMarkers = new Set();
    groups.forEach((group) => {
      const primary = group[0].marker;
      visibleMarkers.add(primary);
      group.slice(1).forEach(({ marker }) => stayMap.removeLayer(marker));
      group.forEach(({ marker }) => {
        if (marker !== primary) marker.closePopup();
      });
      const cluster = group.length > 1;
      const label = cluster
        ? `${group.length} stays`
        : `<strong>${escapeHtml(money(group[0].offering.price))}</strong><small>${escapeHtml(group[0].offering.location.split(",")[0])}</small>`;
      const markerLabel = cluster
        ? `${group.length} nearby stays. Click to zoom in.`
        : `${group[0].offering.name}, ${money(group[0].offering.price)} per night`;
      primary.options.title = markerLabel;
      primary.options.alt = markerLabel;
      const markerLatitude = group.reduce((sum, item) => sum + Number(item.offering.latitude), 0) / group.length;
      const markerLongitude = group.reduce((sum, item) => sum + Number(item.offering.longitude), 0) / group.length;
      primary.setLatLng([markerLatitude, markerLongitude]);
      primary.setIcon(window.L.divIcon({
        className: "map-div-icon",
        html: `<span class="${cluster ? "map-cluster-marker" : "map-price-marker"}">${label}</span>`,
        iconSize: [108, 34],
        iconAnchor: cluster ? [54, 17] : [54, 34],
        popupAnchor: [0, 14]
      }));
      const popup = document.createElement("div");
      popup.className = cluster ? "map-popup map-cluster-popup" : "map-popup";
      group.forEach(({ offering }) => {
        const entry = document.createElement("div");
        entry.className = "map-popup-entry";
        const image = document.createElement("img");
        image.className = "map-popup-photo";
        image.src = photoUrl(offering.image, 320);
        image.alt = "";
        image.loading = "lazy";
        const name = document.createElement("strong");
        name.textContent = offering.name;
        const location = document.createElement("span");
        location.textContent = offering.location;
        const price = document.createElement("b");
        price.textContent = `${money(offering.price)} / night`;
        const open = document.createElement("button");
        open.type = "button";
        open.className = "map-popup-link";
        open.dataset.openOffering = offering.id;
        open.textContent = "View stay →";
        entry.append(image, name, location, price, open);
        popup.append(entry);
      });
      primary.bindPopup(popup, { autoPan: document.body.classList.contains("map-open") });
      primary.getPopup().on("add", (event) => {
        const popupElement = event.target.getElement();
        if (!popupElement) return;
        popupElement.addEventListener("mouseenter", () => window.clearTimeout(mapPopupCloseTimer));
        popupElement.addEventListener("mouseleave", () => {
          mapPopupCloseTimer = window.setTimeout(() => primary.closePopup(), 180);
        });
      });
      if (cluster) {
        primary.off("click");
        primary.on("click", () => {
          if (stayMap.getZoom() >= stayMap.getMaxZoom()) {
            primary.openPopup();
            return;
          }
          const groupBounds = window.L.latLngBounds(
            group.map(({ offering }) => [Number(offering.latitude), Number(offering.longitude)])
          );
          stayMap.fitBounds(groupBounds.pad(0.05), {
            padding: [24, 24],
            maxZoom: stayMap.getMaxZoom()
          });
        });
      }
      if (!stayMap.hasLayer(primary)) primary.addTo(stayMap);
      const markerElement = primary.getElement();
      if (markerElement) {
        markerElement.setAttribute("aria-label", markerLabel);
        markerElement.title = markerLabel;
      }
    });
    stayMarkers.forEach((marker) => {
      if (!visibleMarkers.has(marker)) stayMap.removeLayer(marker);
    });
  }

  function fitCountryBounds() {
    if (!stayMap) return;
    const bounds = countryBoundary && countryBoundary.getBounds().isValid()
      ? countryBoundary.getBounds()
      : window.L.latLngBounds(philippinesBounds);
    const expanded = $("#stay-results-layout").classList.contains("map-expanded");
    stayMap.fitBounds(bounds.pad(expanded ? 0.015 : 0.035), {
      padding: expanded ? [24, 24] : [10, 10],
      maxZoom: expanded ? 6 : 5,
      animate: false
    });
  }

  function renderBookings() {
    const allBookings = currentUser
      ? state.bookings.filter((booking) => booking.accountId === currentUser.id).sort((a, b) => a.checkin.localeCompare(b.checkin))
      : [];
    const activeBookingCount = allBookings.filter((booking) => booking.status !== "cancelled").length;
    $("#booking-count").textContent = String(activeBookingCount);
    $("#booking-count").hidden = activeBookingCount === 0;
    const completed = (booking) => booking.status === "confirmed" && booking.checkout < today;
    const matchingBookings = bookingReferenceSearch
      ? allBookings.filter((booking) =>
        bookingReference(booking).includes(bookingReferenceSearch) ||
        String(booking.id || "").toUpperCase().includes(bookingReferenceSearch))
      : allBookings;
    const bookings = bookingReferenceSearch ? matchingBookings
      : bookingFilter === "completed" ? allBookings.filter(completed)
      : bookingFilter === "cancelled" ? allBookings.filter((booking) => ["cancelled", "rejected"].includes(booking.status))
        : bookingFilter === "upcoming" ? allBookings.filter((booking) => !["cancelled", "rejected"].includes(booking.status) && !completed(booking))
          : [];
    const wishlistMode = bookingFilter === "wishlist";
    const wishlist = state.offerings.filter((offering) => state.favorites.includes(offering.id));
    $("#booking-reference-input").value = bookingReferenceSearch;
    $("#booking-reference-error").textContent = bookingReferenceSearch && !matchingBookings.length
      ? "No booking with that reference was found in your account."
      : "";
    $("#booking-reference-error").classList.toggle("hidden", !bookingReferenceSearch || matchingBookings.length > 0);
    $("#wishlist-grid").hidden = !wishlistMode;
    elements.bookingList.hidden = wishlistMode;
    $("#empty-bookings").classList.toggle("hidden", wishlistMode ? wishlist.length > 0 : bookings.length > 0);
    $("#empty-bookings h3").textContent = wishlistMode ? "No saved stays yet" : bookingReferenceSearch ? "No matching trip" : "You haven’t gone anywhere yet";
    $("#empty-bookings p").textContent = wishlistMode ? "Tap a stay’s heart to keep it here for later." : bookingReferenceSearch ? "Check the Reference ID and try again." : "There’s a good little place out there with your name on it.";
    $("#wishlist-grid").innerHTML = wishlist.map((offering) => renderOfferingCard(offering)).join("");
    elements.bookingList.innerHTML = bookings.map((booking) => {
      const statusClass = booking.status === "pending" ? "pending"
        : booking.status === "confirmed" ? "confirmed" : "cancelled";
      const statusLabel = ({ pending: "Awaiting host", confirmed: "Confirmed", rejected: "Declined", cancelled: "Cancelled" })[booking.status] || "Booking update";
      const reference = bookingReference(booking);
      return `<article class="booking-card${statusClass === "cancelled" ? " cancelled" : ""}">
        <div class="booking-photo-wrap"><img class="booking-photo" src="${photoUrl(booking.image, 420)}" alt="${escapeHtml(booking.offeringName)}"><span class="booking-category booking-status status-${statusClass}" role="status">${escapeHtml(statusLabel)}</span></div>
        <div class="booking-detail">
          <h3>${escapeHtml(booking.offeringName)}</h3>
          <p class="booking-date-line"><strong>${escapeHtml(stayDates(booking.checkin, booking.checkout))}</strong><span class="detail-separator">·</span>${Number(booking.guests)} ${Number(booking.guests) === 1 ? "guest" : "guests"}</p>
          <p class="booking-contact">Ref: <span>${escapeHtml(reference)}</span></p>
        </div>
        <div class="booking-actions"><span class="booking-total-label">${booking.propertyId ? "Estimated total" : "Indicative total"}</span><strong>${money(booking.totalPrice || booking.total)}</strong><button type="button" class="button button-outline" data-view-voucher="${escapeHtml(booking.id)}" aria-label="View voucher for ${escapeHtml(booking.offeringName)}">View voucher</button>${["pending", "confirmed"].includes(booking.status) && !completed(booking) ? `<button type="button" class="button button-outline" data-cancel-booking="${escapeHtml(booking.id)}" aria-label="Cancel booking for ${escapeHtml(booking.offeringName)}">Cancel</button>` : ""}</div>
      </article>`;
    }).join("");
    $$("[data-booking-filter]").forEach((button) => {
      button.classList.toggle("selected", button.dataset.bookingFilter === bookingFilter);
      button.setAttribute("aria-selected", String(button.dataset.bookingFilter === bookingFilter));
    });
  }

  function renderPropertyTable(offerings, isAdmin) {
    const query = adminPropertySearch.toLowerCase();
    const filtered = offerings.filter((offering) => {
      const matchesQuery = !query ||
        `${offering.name} ${offering.location} ${offering.category} ${offering.property && offering.property.type || ""}`
          .toLowerCase().includes(query);
      return matchesQuery && (adminPropertyType === "all" || stayTypeGroup(offering) === adminPropertyType);
    });
    const pageSize = isAdmin ? 6 : Math.max(filtered.length, 1);
    const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
    adminPropertyPage = Math.min(Math.max(1, adminPropertyPage), pageCount);
    const pageItems = filtered.slice((adminPropertyPage - 1) * pageSize, adminPropertyPage * pageSize);
    elements.manageOfferings.innerHTML = pageItems.length ? `<table class="properties-table"><thead><tr><th>Property</th><th>Type</th><th>Room inventory &amp; rates</th><th>Actions</th></tr></thead><tbody>${pageItems.map((offering) => {
      const property = offering.property;
      const rooms = property && property.rooms || [];
      const inventory = rooms.length
        ? `<span class="property-inventory-summary"><strong>${rooms.length} room type${rooms.length === 1 ? "" : "s"}</strong><small>From ${money(Math.min(...rooms.map((room) => Number(room.price_per_night_php))))} / night</small></span>`
        : `<span class="property-inventory-empty">${property ? "No room types yet" : "Room inventory not set up"}</span>`;
      const actions = `<button type="button" class="button button-outline" data-manage-rooms="${escapeHtml(property && property.id || "")}" data-offering-id="${escapeHtml(offering.id)}">Manage Rooms</button>${property
        ? `<button type="button" class="button button-outline" data-edit-hotel="${escapeHtml(property.id)}">Edit</button><button type="button" class="button button-outline delete-button" data-delete-property="${escapeHtml(property.id)}">Delete</button>`
        : `<button type="button" class="button button-outline" data-edit-offering="${escapeHtml(offering.id)}">Edit</button><button type="button" class="button button-outline delete-button" data-delete-offering="${escapeHtml(offering.id)}">Delete</button>`}`;
      return `<tr><td><div class="property-table-name"><img src="${photoUrl(offering.image, 180)}" alt="" loading="lazy"><span><strong>${escapeHtml(offering.name)}</strong><small>${escapeHtml(offering.location)}</small></span></div></td><td>${escapeHtml(property ? property.type : offering.category)}${property && property.isSample ? `<small class="property-sample-label">Sample data</small>` : ""}</td><td class="property-inventory-cell">${inventory}</td><td><div class="property-table-actions">${actions}</div></td></tr>`;
    }).join("")}</tbody></table>` : `<div class="manage-empty"><p>${offerings.length ? "No listings match those filters." : "No properties are available to manage yet."}</p></div>`;
    const start = filtered.length ? (adminPropertyPage - 1) * pageSize + 1 : 0;
    const end = Math.min(adminPropertyPage * pageSize, filtered.length);
    $("#admin-property-count").textContent = `${start}–${end} of ${filtered.length} listings`;
    $("#admin-property-page-label").textContent = `Page ${adminPropertyPage} of ${pageCount}`;
    $("#admin-property-previous").disabled = adminPropertyPage <= 1;
    $("#admin-property-next").disabled = adminPropertyPage >= pageCount;
    $("#admin-property-pagination").hidden = !isAdmin || pageCount <= 1;
  }

  function renderManager() {
    const isAdmin = currentUser && currentUser.role === "admin";
    const offerings = isAdmin
      ? state.offerings
      : currentUser && currentUser.role === "host"
        ? state.offerings.filter((offering) => offering.ownerId === currentUser.id)
      : [];
    $("#manage-title").innerHTML = isAdmin ? "Gather <em>admin.</em>" : "Your place, <em>their story.</em>";
    $("#manage-eyebrow").textContent = isAdmin ? "SITE-WIDE LISTING AND BOOKING CONTROLS" : "FOR PEOPLE WHO HAVE A PLACE TO SHARE";
    $("#manage-intro-copy").textContent = isAdmin
      ? "Edit every listing and booking detail across Gather."
      : "Manage your space, set your availability, welcome someone new.";
    $("#manage-add-label").textContent = "Add your place";
    $("#add-offering-button").hidden = isAdmin;
    $("#add-offering-inline").hidden = !isAdmin;
    $("#manage-panel-label").textContent = isAdmin ? "GATHER PROPERTY INVENTORY" : "YOUR LITTLE CORNER OF GATHER";
    $("#manage-panel-title").textContent = isAdmin ? "All listings" : "Your listings";
    $("#admin-property-tools").hidden = !isAdmin;
    $("#admin-kpi-strip").hidden = !isAdmin;
    $("#admin-primary-tabs").hidden = !isAdmin;
    $("#admin-booking-tools").hidden = !isAdmin;
    $("#admin-properties-panel").hidden = Boolean(isAdmin) && adminActiveTab !== "properties";
    $("#admin-bookings-panel").hidden = Boolean(isAdmin) && adminActiveTab !== "bookings";
    $("#host-reservations-title").innerHTML = isAdmin ? "Booking <em>management.</em>" : "Booking <em>requests.</em>";
    $("#host-reservations-kicker").textContent = isAdmin ? "ALL GATHER BOOKING RECORDS" : "GUEST INTEREST IN YOUR PLACES";
    $("#host-request-note").textContent = isAdmin
      ? "Review, confirm, or manage guest reservations. Confirming rechecks live room availability and sends the guest an automated booking status email."
      : "Accept or decline pending requests for your listings. Contact guests directly to verify availability, rates, and terms.";
    $("#offering-count").textContent = `${offerings.length} ${offerings.length === 1 ? "property" : "properties"}`;
    if (isAdmin) {
      const pendingCount = state.bookings.filter((booking) => booking.status === "pending").length;
      $("#admin-kpi-properties").textContent = String(state.offerings.length);
      $("#admin-kpi-bookings").textContent = String(state.bookings.length);
      $("#admin-kpi-revenue").textContent = money(state.bookings
        .filter((booking) => booking.status === "confirmed")
        .reduce((sum, booking) => sum + Number(booking.totalPrice || booking.total || 0), 0));
      $("#admin-kpi-pending").textContent = String(pendingCount);
      $("#admin-tab-booking-count").textContent = String(pendingCount);
      $("#admin-tab-property-count").textContent = String(state.offerings.length);
      $$("[data-admin-tab]").forEach((button) => {
        const selected = button.dataset.adminTab === adminActiveTab;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-selected", String(selected));
      });
    }
    $("#admin-property-search").value = adminPropertySearch;
    $("#admin-property-type").value = adminPropertyType;
    renderPropertyTable(offerings, Boolean(isAdmin));
    $("#admin-booking-search").value = adminBookingSearch;
    $$("[data-admin-booking-filter]").forEach((button) => {
      const selected = button.dataset.adminBookingFilter === adminBookingFilter;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-selected", String(selected));
    });
    renderManagerBookings(offerings, isAdmin);
  }

  function renderManagerBookings(offerings, isAdmin) {
    const hostIds = new Set(offerings.map((offering) => offering.id));
    let incoming = currentUser
      ? (isAdmin ? state.bookings : state.bookings.filter((booking) => hostIds.has(booking.offeringId))).sort((a, b) => a.checkin.localeCompare(b.checkin))
      : [];
    if (isAdmin && adminBookingFilter !== "all") {
      incoming = incoming.filter((booking) => adminBookingFilter === "cancelled"
        ? ["cancelled", "rejected"].includes(booking.status)
        : booking.status === adminBookingFilter);
    }
    if (isAdmin && adminBookingSearch) {
      const query = adminBookingSearch.toUpperCase();
      incoming = incoming.filter((booking) =>
        `${booking.name || ""} ${booking.email || ""} ${bookingReference(booking)}`.toUpperCase().includes(query)
      );
    }
    $("#host-booking-empty").textContent = isAdmin ? "No booking records yet." : "New booking requests for your places will show up here.";
    $("#host-booking-empty").classList.toggle("hidden", incoming.length > 0);
    $("#host-booking-list").innerHTML = incoming.map((booking) => {
      const status = ["cancelled", "rejected"].includes(booking.status) ? "cancelled" : booking.status;
      const statusLabel = ({ pending: "Pending", confirmed: "Confirmed", rejected: "Declined", cancelled: "Cancelled" })[booking.status] || booking.status;
        const adminActions = isAdmin
          ? `${booking.status === "pending" ? `<button type="button" class="button button-dark" data-booking-decision="confirmed" data-booking-id="${escapeHtml(booking.id)}">Confirm</button><button type="button" class="button button-outline" data-booking-decision="rejected" data-booking-id="${escapeHtml(booking.id)}">Decline</button>` : ""}<button type="button" class="button button-outline" data-view-voucher="${escapeHtml(booking.id)}">View Voucher</button>${booking.status === "confirmed" ? `<button type="button" class="button button-outline" data-admin-booking-status="cancelled" data-booking-id="${escapeHtml(booking.id)}">Cancel</button>` : ""}<button type="button" class="button button-outline booking-admin-edit" data-edit-booking="${escapeHtml(booking.id)}">Edit details</button>`
        : booking.status === "pending"
          ? `<button type="button" class="button button-dark" data-booking-decision="confirmed" data-booking-id="${escapeHtml(booking.id)}">Accept</button><button type="button" class="button button-outline" data-booking-decision="rejected" data-booking-id="${escapeHtml(booking.id)}">Decline</button>`
          : "";
      return `<article class="host-booking">
        <div class="host-booking-main"><span class="booking-status status-${status}">${escapeHtml(statusLabel)} · ${Number(booking.guests)} ${Number(booking.guests) === 1 ? "guest" : "guests"}</span><h3>${escapeHtml(booking.offeringName)}</h3><p>${escapeHtml(stayDates(booking.checkin, booking.checkout))} · ${Number(booking.nights)} ${Number(booking.nights) === 1 ? "night" : "nights"}</p><p>Guest: ${escapeHtml(booking.name)}${booking.email ? ` · ${escapeHtml(booking.email)}` : ""}</p><p>Reference: <strong>${escapeHtml(bookingReference(booking))}</strong></p></div>
        <div class="host-booking-actions"><strong class="host-booking-total">${money(booking.totalPrice || booking.total)}</strong><div class="booking-decision-actions">${adminActions}</div></div>
      </article>`;
    }).join("");
  }

  function openHotelPropertyForm(property, setupOffering) {
    const editing = Boolean(property);
    const value = property || (setupOffering ? propertyDraftFromOffering(setupOffering) : {});
    elements.modal.classList.remove("auth-backdrop", "auth-modal");
    elements.modalContent.innerHTML = `<div class="modal-heading"><span class="modal-kicker">${currentUser && currentUser.role === "admin" ? "GATHER ADMIN · PROPERTY INVENTORY" : "HOST DASHBOARD · PROPERTY DETAILS"}</span><h2 id="modal-title">${editing ? "Edit" : setupOffering ? "Set up inventory for" : "Add a"} <em>${setupOffering ? `${escapeHtml(setupOffering.name)}.` : "stay."}</em></h2><p>${setupOffering ? "This connects room inventory to the existing Gather listing; it will not create a duplicate. Add accurate address, photo, and room details." : "Only add details you are authorized to publish. New properties need at least one room before they can accept a request."}</p></div>
      <form class="offering-form" id="hotel-property-form" data-property-id="${escapeHtml(value.id || "")}" data-legacy-offering-id="${escapeHtml(setupOffering && setupOffering.id || value.legacyOfferingId || "")}">
        <div class="form-grid"><label>Property name<input name="name" value="${escapeHtml(value.name || "")}" minlength="2" maxlength="120" required></label><label>Stay type<select name="propertyType" required>${["Hotel","Beach Resort","Staycation Condo","Private Villa / Kubo","Boutique Inn"].map((item) => `<option${item === value.type ? " selected" : ""}>${item}</option>`).join("")}</select></label></div>
        <div class="form-grid"><label>Region<input name="region" value="${escapeHtml(value.region || "")}" maxlength="80" required></label><label>Province<input name="province" value="${escapeHtml(value.province || "")}" maxlength="80" required></label><label>City / municipality<input name="city" value="${escapeHtml(value.city || "")}" maxlength="80" required></label><label>Barangay / street address<input name="address" value="${escapeHtml(value.address || "")}" maxlength="240" required></label></div>
        <label>Description<textarea name="description" rows="3" maxlength="4000">${escapeHtml(value.description || "")}</textarea></label>
        <div class="form-grid"><label>Latitude<input name="latitude" type="number" step="any" min="4" max="22" value="${value.latitude == null ? "" : Number(value.latitude)}"></label><label>Longitude<input name="longitude" type="number" step="any" min="115" max="128" value="${value.longitude == null ? "" : Number(value.longitude)}"></label><label>Star rating<input name="starRating" type="number" min="1" max="5" step="0.5" value="${value.starRating || ""}"></label></div>
        <div class="form-grid"><label>Check-in time<input name="checkInTime" type="time" value="${escapeHtml(value.checkInTime || "15:00")}" required></label><label>Check-out time<input name="checkOutTime" type="time" value="${escapeHtml(value.checkOutTime || "11:00")}" required></label></div>
        <label>Cancellation policy<textarea name="cancellationPolicy" rows="2" maxlength="1000">${escapeHtml(value.cancellationPolicy || "Contact the property for its cancellation terms.")}</textarea></label>
        <label class="inline-checkbox"><input type="checkbox" name="freeCancellation"${value.freeCancellation ? " checked" : ""}> This rate includes free cancellation</label>
        <fieldset><legend>Amenities</legend><div class="amenity-filters">${["Free Wi-Fi","Backup Generator","Beachfront","Swimming Pool","Free Breakfast","Air Conditioning","Pet-Friendly","Free Parking"].map((item) => `<label><input type="checkbox" name="amenities" value="${escapeHtml(item)}"${(value.amenities || []).includes(item) ? " checked" : ""}>${escapeHtml(item)}</label>`).join("")}</div></fieldset>
        <fieldset><legend>Accepted payment selections</legend><div class="amenity-filters">${[["gcash","GCash"],["maya","Maya"],["card","Credit/debit card"],["pay_at_property","Pay at property"]].map(([key,label]) => `<label><input type="checkbox" name="paymentMethods" value="${key}"${(value.paymentMethods || ["gcash","maya","card","pay_at_property"]).includes(key) ? " checked" : ""}>${label}</label>`).join("")}</div></fieldset>
        <label>Property photos (JPG, PNG, WebP · up to 5 MB each)<input name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>
        <p class="form-error hidden" id="hotel-property-error" role="alert"></p><div class="confirm-row"><span class="form-hint">Prices and payment choices are demo metadata. No real payment is processed.</span><button class="button button-primary" type="submit">Save property <span aria-hidden="true">→</span></button></div>
      </form>`;
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  function propertyDraftFromOffering(offering) {
    const locationParts = String(offering.location || "").split(",").map((part) => part.trim());
    const city = locationParts[0] || "";
    const province = locationParts[1] || "";
    const regions = {
    Aklan: "Western Visayas", Palawan: "MIMAROPA", Cebu: "Central Visayas",
    Bohol: "Central Visayas", Benguet: "Cordillera Administrative Region",
    Cavite: "CALABARZON", Quezon: "CALABARZON", "Surigao del Norte": "Caraga",
    "Ilocos Sur": "Ilocos Region", "Metro Manila": "National Capital Region",
    Makati: "National Capital Region", Manila: "National Capital Region",
    Taguig: "National Capital Region"
    };
    const category = String(offering.category || "").toLowerCase();
    const type = category.includes("beach") || category.includes("island")
    ? "Beach Resort"
    : category.includes("villa") || category.includes("cabin")
      ? "Private Villa / Kubo"
      : category.includes("boutique") || category.includes("heritage")
        ? "Boutique Inn"
        : category.includes("condo") || category.includes("apartment")
          ? "Staycation Condo"
          : "Hotel";
    return {
    name: offering.name,
    type,
    region: regions[province] || regions[city] || "",
    province,
    city,
    address: "",
    description: offering.description || "",
    latitude: offering.latitude,
    longitude: offering.longitude,
    starRating: offering.starRating,
    images: offering.image ? [offering.image] : [],
    amenities: [],
    paymentMethods: ["gcash", "maya", "card", "pay_at_property"],
    legacyOfferingId: offering.id
    };
  }

  function openHotelInventoryManager(propertyId, offeringId) {
    if (!currentUser) return;
    const offering = state.offerings.find((item) => item.id === offeringId || (propertyId && item.propertyId === propertyId));
    if (!offering) return;
    const property = offering.property;
    if (!property) {
      if (!hotelSchemaAvailable) {
        showToast("Room inventory needs the Supabase hotel schema migration before it can be set up.");
        return;
      }
      openHotelPropertyForm(null, offering);
      return;
    }
    if (currentUser.role !== "admin" && property.hostId !== currentUser.id) {
      showToast("You do not have permission to manage this room inventory.");
      return;
    }
    const rooms = property.rooms || [];
    elements.modal.classList.remove("auth-backdrop", "auth-modal");
    elements.modalContent.innerHTML = `<div class="modal-heading"><span class="modal-kicker">PROPERTY INVENTORY · ${escapeHtml(offering.name)}</span><h2 id="modal-title">Manage <em>rooms.</em></h2><p>Rates are in Philippine pesos. Inventory is checked against overlapping reservations.</p></div><div class="hotel-inventory-manager">${rooms.length ? rooms.map((room) => `<article class="inventory-room-row"><div><strong>${escapeHtml(room.name)}</strong><small>${escapeHtml(room.bed_type || "Bed type not set")} · Up to ${Number(room.max_adults) + Number(room.max_children)} guests · ${Number(room.total_inventory)} in inventory</small><small>${money(room.price_per_night_php)} / night${room.original_price_php ? ` · ${money(room.original_price_php)} before discount` : ""}</small></div><button type="button" class="button button-outline" data-edit-room="${escapeHtml(room.id)}" data-property-id="${escapeHtml(property.id)}">Edit room</button></article>`).join("") : `<p class="inventory-empty">No room types have been added to this property yet.</p>`}<div class="properties-panel-actions"><button type="button" class="button button-outline" data-close-modal>Close</button><button type="button" class="button button-primary" data-add-room="${escapeHtml(property.id)}">Add room type</button></div></div>`;
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  function openHotelRoomForm(propertyId, room) {
    const offering = state.offerings.find((item) => item.propertyId === propertyId);
    if (!offering || !offering.property) return;
    elements.modal.classList.remove("auth-backdrop", "auth-modal");
    elements.modalContent.innerHTML = `<div class="modal-heading"><span class="modal-kicker">HOST DASHBOARD · ROOM INVENTORY</span><h2 id="modal-title">${room ? "Update" : "Add"} a <em>room.</em></h2><p>${escapeHtml(offering.name)}</p></div><form class="offering-form" id="hotel-room-form" data-room-id="${escapeHtml(room && room.id || "")}" data-property-id="${escapeHtml(propertyId)}">
      <label>Room name<input name="name" value="${escapeHtml(room && room.name || "")}" minlength="2" maxlength="120" required></label><label>Description<textarea name="description" rows="2" maxlength="2000">${escapeHtml(room && room.description || "")}</textarea></label>
      <div class="form-grid"><label>Nightly rate (PHP)<input name="price" type="number" min="500" max="2000000" step="100" value="${Number(room && room.price_per_night_php || 5000)}" required></label><label>Original nightly rate (optional)<input name="originalPrice" type="number" min="${Number(room && room.price_per_night_php || 5000)}" max="2000000" step="100" value="${room && room.original_price_php || ""}" placeholder="Shown as a discount only when higher"></label><label>Total inventory<input name="inventory" type="number" min="1" max="1000" value="${Number(room && room.total_inventory || 1)}" required></label></div>
      <div class="form-grid"><label>Max adults<input name="adults" type="number" min="1" max="20" value="${Number(room && room.max_adults || 2)}" required></label><label>Max children<input name="children" type="number" min="0" max="20" value="${Number(room && room.max_children || 0)}" required></label></div>
      <label>Bed type<input name="bedType" value="${escapeHtml(room && room.bed_type || "Double bed")}" maxlength="80"></label><label>Room amenities (comma separated)<input name="amenities" value="${escapeHtml((room && room.amenities || []).join(", "))}" maxlength="300"></label>
      <label>Room photos (JPG, PNG, WebP · up to 5 MB each)<input name="roomImages" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>
      <p class="form-error hidden" id="hotel-room-error" role="alert"></p><div class="confirm-row"><span class="form-hint">Inventory applies per room type and date range.</span><button class="button button-primary" type="submit">Save room</button></div>
    </form>`;
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  async function saveHotelPropertyForm(form) {
    const data = new FormData(form);
    const error = $("#hotel-property-error");
    const submit = $('button[type="submit"]', form);
    error.classList.add("hidden");
    const id = form.dataset.propertyId || window.crypto.randomUUID();
    const oldOffering = state.offerings.find((item) => item.propertyId === id);
    const oldProperty = oldOffering && oldOffering.property;
    const selectedMethods = data.getAll("paymentMethods").map(String);
    if (!selectedMethods.length) {
      error.textContent = "Select at least one payment option.";
      error.classList.remove("hidden");
      return;
    }
    const latText = String(data.get("latitude") || "");
    const lngText = String(data.get("longitude") || "");
    if (Boolean(latText) !== Boolean(lngText)) {
      error.textContent = "Enter both map coordinates, or leave both blank.";
      error.classList.remove("hidden");
      return;
    }
    const linkedOffering = state.offerings.find((item) => item.id === form.dataset.legacyOfferingId);
    const images = oldProperty ? [...oldProperty.images] : linkedOffering && linkedOffering.image ? [linkedOffering.image] : [];
    const newFiles = Array.from(form.elements.images.files || []);
    const roomPhotos = oldProperty ? oldProperty.rooms.flatMap((room) => room.images || []) : [];
    if (new Set(images.concat(roomPhotos)).size + newFiles.length < 5) {
      error.textContent = "Add at least five property or room photos before saving this stay.";
      error.classList.remove("hidden");
      return;
    }
    submit.disabled = true;
    try {
      for (const file of newFiles) {
        const uploaded = await GatherData.uploadPropertyImage(file, currentUser.id, id);
        images.push(uploaded.url);
      }
      const property = await GatherData.saveProperty({
        id,
        host_id: oldProperty ? oldProperty.hostId : linkedOffering && linkedOffering.ownerId || currentUser.id,
        legacy_offering_id: form.dataset.legacyOfferingId || null,
        name: String(data.get("name")).trim(),
        slug: oldProperty ? oldProperty.slug : `${String(data.get("name")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)}-${id.slice(0, 8)}`,
        description: String(data.get("description") || "").trim(),
        region: String(data.get("region")).trim(), province: String(data.get("province")).trim(),
        city: String(data.get("city")).trim(), barangay_address: String(data.get("address")).trim(),
        latitude: latText ? Number(latText) : null, longitude: lngText ? Number(lngText) : null,
        star_rating: data.get("starRating") ? Number(data.get("starRating")) : null,
        property_type: String(data.get("propertyType")),
        amenities: data.getAll("amenities").map(String), payment_methods: selectedMethods, images,
        check_in_time: String(data.get("checkInTime")), check_out_time: String(data.get("checkOutTime")),
        cancellation_policy: String(data.get("cancellationPolicy") || "").trim(),
        free_cancellation: data.get("freeCancellation") === "on",
        is_active: true, is_sample: oldProperty ? oldProperty.isSample : false
      });
      closeModal();
      await refreshSharedData();
      if (oldProperty) showToast("Property details saved.");
      else {
        openHotelInventoryManager(property.id, form.dataset.legacyOfferingId);
        showToast("Property inventory is set up. Add room types and rates to make it bookable.");
      }
    } catch (caught) {
      error.textContent = caught.message;
      error.classList.remove("hidden");
    } finally {
      if (!elements.modal.classList.contains("hidden")) submit.disabled = false;
    }
  }

  async function saveHotelRoomForm(form) {
    const data = new FormData(form);
    const error = $("#hotel-room-error");
    const submit = $('button[type="submit"]', form);
    const roomId = form.dataset.roomId || window.crypto.randomUUID();
    const offering = state.offerings.find((item) => item.propertyId === form.dataset.propertyId);
    const oldRoom = offering && offering.property.rooms.find((room) => room.id === roomId);
    const nightlyRate = Number(data.get("price"));
    const originalPrice = String(data.get("originalPrice") || "").trim();
    error.classList.add("hidden");
    if (originalPrice && Number(originalPrice) < nightlyRate) {
      error.textContent = "The original rate must be equal to or higher than the nightly rate.";
      error.classList.remove("hidden");
      return;
    }
    submit.disabled = true;
    try {
      const images = oldRoom ? [...(oldRoom.images || [])] : [];
      for (const file of Array.from(form.elements.roomImages.files || [])) {
        const uploaded = await GatherData.uploadPropertyImage(file, currentUser.id, form.dataset.propertyId);
        images.push(uploaded.url);
      }
      await GatherData.saveRoom({
        id: roomId, property_id: form.dataset.propertyId, name: String(data.get("name")).trim(),
        description: String(data.get("description") || "").trim(),
        price_per_night_php: nightlyRate, original_price_php: originalPrice ? Number(originalPrice) : null, max_adults: Number(data.get("adults")),
        max_children: Number(data.get("children")), total_inventory: Number(data.get("inventory")),
        bed_type: String(data.get("bedType") || "").trim(),
        amenities: String(data.get("amenities") || "").split(",").map((item) => item.trim()).filter(Boolean),
        images, is_active: true
      });
      closeModal();
      await refreshSharedData();
      showToast("Room details and inventory saved.");
    } catch (caught) {
      error.textContent = caught.message;
      error.classList.remove("hidden");
    } finally {
      if (!elements.modal.classList.contains("hidden")) submit.disabled = false;
    }
  }

  function openAdminBookingForm(bookingId) {
    if (!currentUser || currentUser.role !== "admin") return;
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (!booking) return;
    const options = state.offerings.map((offering) =>
      `<option value="${escapeHtml(offering.id)}"${offering.id === booking.offeringId ? " selected" : ""}>${escapeHtml(offering.name)} · ${escapeHtml(offering.location)}</option>`
    ).join("");
    elements.modalContent.innerHTML = `
      <div class="modal-heading form-modal-heading"><span class="modal-kicker">GATHER ADMIN · BOOKING DETAILS</span><h2 id="modal-title">Edit <em>booking.</em></h2><p>Changes update the shared booking record and its stay details.</p></div>
      <form class="offering-form admin-booking-form" id="admin-booking-form">
        <label>Stay<select name="offeringId" required>${options}</select></label>
        <div class="form-grid"><label>Check in<input name="checkin" type="date" value="${escapeHtml(booking.checkin)}" required></label><label>Check out<input name="checkout" type="date" value="${escapeHtml(booking.checkout)}" required></label></div>
        <div class="form-grid"><label>Guests<input name="guests" type="number" min="1" max="20" value="${Number(booking.guests)}" required></label><label>Price per night (PHP)<input name="price" type="number" min="100" max="999999" step="100" value="${Number(booking.price)}" required></label></div>
        <label>Booking status<select name="status"><option value="pending"${booking.status === "pending" ? " selected" : ""}>Pending</option><option value="confirmed"${booking.status === "confirmed" ? " selected" : ""}>Confirmed</option><option value="rejected"${booking.status === "rejected" ? " selected" : ""}>Declined</option><option value="cancelled"${booking.status === "cancelled" ? " selected" : ""}>Cancelled</option></select></label>
        <div class="form-grid"><label>Guest name<input name="guestName" value="${escapeHtml(booking.name)}" maxlength="80" required></label><label>Guest email<input name="guestEmail" type="email" value="${escapeHtml(booking.email || "")}" maxlength="254"></label></div>
        <label>Guest notes<textarea name="notes" rows="3" maxlength="400">${escapeHtml(booking.notes || "")}</textarea></label>
        <p class="form-error hidden" id="form-error" role="alert"></p>
        <div class="confirm-row"><span class="form-hint">${escapeHtml(booking.id)}</span><button class="button button-dark" type="submit">Save booking <span aria-hidden="true">→</span></button></div>
      </form>`;
    elements.modal.classList.remove("auth-modal");
    elements.modal.classList.remove("auth-backdrop");
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    const form = $("#admin-booking-form");
    form.dataset.bookingId = booking.id;
    const staySelect = $('[name="offeringId"]', form);
    staySelect.addEventListener("change", () => {
      const selectedOffering = state.offerings.find((item) => item.id === staySelect.value);
      if (!selectedOffering) return;
      const guestCount = $('[name="guests"]', form);
      guestCount.max = String(selectedOffering.guests);
      guestCount.value = String(Math.min(Number(guestCount.value), Number(selectedOffering.guests)));
      $('[name="price"]', form).value = String(selectedOffering.price);
    });
    form.addEventListener("submit", submitAdminBooking);
    $('[name="offeringId"]', form).focus();
  }

  async function submitAdminBooking(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const offering = state.offerings.find((item) => item.id === data.get("offeringId"));
    if (!offering || !currentUser || currentUser.role !== "admin") return;
    const error = $("#form-error");
    const updated = {
      bookingId: form.dataset.bookingId,
      offeringId: offering.id,
      checkin: data.get("checkin"),
      checkout: data.get("checkout"),
      guests: Number(data.get("guests")),
      price: Number(data.get("price")),
      status: data.get("status"),
      guestName: data.get("guestName").trim(),
      guestEmail: data.get("guestEmail").trim(),
      notes: data.get("notes").trim()
    };
    if (!updated.bookingId) {
      error.textContent = "This booking could not be found.";
      error.classList.remove("hidden");
      return;
    }
    const submit = $('button[type="submit"]', form);
    submit.disabled = true;
    error.classList.add("hidden");
    try {
      const previous = state.bookings.find((item) => item.id === updated.bookingId);
      const confirmed = await requestConfirmation({
        title: "Save booking changes?",
        message: `Update the booking for ${updated.guestName} at ${offering.name}? The stay total will be recalculated from the dates and nightly rate.`,
        confirmLabel: "Save changes"
      });
      if (!confirmed) return;
      const saved = await GatherData.updateBookingAdmin(updated);
      const index = state.bookings.findIndex((item) => item.id === saved.id);
      if (index >= 0) state.bookings[index] = saved;
      closeModal();
      renderAll();
      refreshSharedData().catch((refreshError) => {
        console.error("Booking was saved, but shared data could not be refreshed.", refreshError);
        showToast(`Booking saved, but refresh failed: ${refreshError.message}`);
      });
      showToast("Booking details updated.");
      if (previous && previous.status !== saved.status && ["confirmed", "rejected", "cancelled"].includes(saved.status)) {
        sendGuestBookingEmail(saved.id, saved.status);
      }
    } catch (caught) {
      error.textContent = caught.message;
      error.classList.remove("hidden");
    } finally {
      if (!elements.modal.classList.contains("hidden")) submit.disabled = false;
    }
  }

  function dateInputsMarkup(checkin, checkout, prefix) {
    return `<div class="date-pair"><label>Check in<input type="date" id="${prefix}-checkin" value="${escapeHtml(checkin)}" min="${minDate}" required></label><label>Check out<input type="date" id="${prefix}-checkout" value="${escapeHtml(checkout)}" min="${Booking.addDays(checkin, 1)}" required></label></div>`;
  }

  function openBookingModal(offeringId) {
    const offering = state.offerings.find((item) => item.id === offeringId);
    if (!offering) return;
    if (offering.property) {
      const roomId = pendingHotelRoomId || (offering.property.rooms[0] && offering.property.rooms[0].id);
      pendingHotelRoomId = null;
      if (roomId) openHotelCheckout(offeringId, roomId);
      else showToast("This property has no active room inventory yet.");
      return;
    }
    const chatPreferences = window.GatherChatBookingPreferences;
    if (chatPreferences) {
      if (chatPreferences.dates && Booking.parseDate(chatPreferences.dates.checkin) &&
          Booking.parseDate(chatPreferences.dates.checkout) && chatPreferences.dates.checkin >= minDate &&
          chatPreferences.dates.checkout > chatPreferences.dates.checkin) {
        searchCheckin = chatPreferences.dates.checkin;
        searchCheckout = chatPreferences.dates.checkout;
      }
      if (Number.isInteger(chatPreferences.guests) && chatPreferences.guests >= 1 && chatPreferences.guests <= 20) {
        searchGuests = chatPreferences.guests;
        searchAdults = chatPreferences.guests;
        searchChildren = 0;
      }
      window.GatherChatBookingPreferences = null;
      syncSearchForms();
    }
    if (!currentUser || currentUser.isAnonymous) {
      openAuthModal("signup", "guest", { type: "booking", offeringId });
      return;
    }
    $(".modal", elements.modal).classList.remove("auth-modal");
    elements.modal.classList.remove("auth-backdrop");
    activeOfferingId = offeringId;
    const checkin = searchCheckin;
    const checkout = searchCheckout;
    const paymentMethods = ["gcash", "maya", "card", "pay_at_property"];
    const paymentLabels = {
      gcash: "GCash", maya: "Maya", card: "Card", pay_at_property: "Pay at Property"
    };
    const initialPaymentMethod = paymentMethods.includes("pay_at_property") ? "pay_at_property" : paymentMethods[0];
    const guestName = currentUser.name || "Gather guest";
    const nights = Booking.getNights(checkin, checkout);
    const initialTotal = Number(offering.price) * nights;
    elements.modalContent.innerHTML = `
      <div class="checkout-compact-header"><div><span class="modal-kicker">BOOKING REQUEST</span><h2 id="modal-title">${escapeHtml(offering.name)}</h2><p id="booking-header-dates">${escapeHtml(stayDates(checkin, checkout))}</p></div><strong id="booking-header-total">${money(initialTotal)}</strong></div>
      <form class="booking-form compact-booking-form" id="booking-form">
        <div class="booking-stay-fields">${dateInputsMarkup(checkin, checkout, "booking")}<label>Guests<select name="guests">${Array.from({ length: Number(offering.guests) }, (_, index) => index + 1).map((count) => `<option value="${count}"${count === Math.min(searchGuests, Number(offering.guests)) ? " selected" : ""}>${count} ${count === 1 ? "guest" : "guests"}</option>`).join("")}</select></label></div>
        <div class="booking-live-breakdown" id="booking-live-breakdown" aria-live="polite"><span>${money(offering.price)} × ${nights} ${nights === 1 ? "night" : "nights"}</span><strong>Total: ${money(initialTotal)}</strong></div>
        <section class="checkout-form-section"><h3>Your details</h3>
          <div class="signed-in-details"><span class="profile-dot">${escapeHtml(guestName.charAt(0).toUpperCase())}</span><div><strong>${escapeHtml(guestName)}</strong><span>${escapeHtml(currentUser.email || "")}</span></div><small>Booking as a Gather guest</small></div>
          <label class="booking-mobile-label">Mobile number (+63)<input name="guestPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+639171234567" value="${escapeHtml(currentUser.phone || "")}" pattern="\\+639[0-9]{9}" required></label>
        </section>
        <section class="checkout-form-section"><h3>Payment &amp; promo</h3>
          <div class="payment-method-grid compact-payment-grid">${paymentMethods.map((method) => `<label class="payment-choice"><input type="radio" name="paymentMethod" value="${method}"${method === initialPaymentMethod ? " checked" : ""} required><span>${paymentLabels[method]}</span></label>`).join("")}</div>
          <label class="wallet-reference" id="booking-wallet-reference-label" hidden>Mock e-wallet reference<input name="paymentReference" type="text" minlength="4" maxlength="32" pattern="[A-Za-z0-9-]{4,32}" placeholder="Example: GC-123456" autocomplete="off"></label>
          <details class="checkout-optional"><summary>+ Add promo code (e.g. PINAS10)</summary><label>Promo code<input name="promoCode" type="text" maxlength="30" autocomplete="off" placeholder="PINAS10 or STAYCATION500"></label><p class="form-error hidden" id="booking-promo-error" role="status"></p></details>
          <details class="checkout-optional"><summary>+ Add a note for your host</summary><label>Note for your host<textarea name="notes" rows="2" maxlength="400" placeholder="Optional details for the property"></textarea></label></details>
        </section>
        <p class="booking-email-disclosure">Saved in Gather only—not sent to the property. Confirm stay details directly.</p>
        <p class="form-error hidden" id="form-error" role="alert"></p>
      </form>`;
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    const modal = $(".modal", elements.modal);
    modal.classList.add("checkout-modal");
    const checkoutFooter = $("#modal-sticky-footer");
    checkoutFooter.innerHTML = `<span>No payment is collected now.</span><button class="button button-dark" id="booking-confirm-button" type="submit" form="booking-form">Confirm Booking (${money(initialTotal)}) <span aria-hidden="true">→</span></button>`;
    checkoutFooter.hidden = false;
    $("#booking-form").addEventListener("submit", submitBooking);
    $('select[name="guests"]', $("#booking-form")).addEventListener("change", (event) => {
      searchGuests = Number(event.currentTarget.value);
      searchAdults = Math.min(searchAdults, searchGuests);
      searchChildren = searchGuests - searchAdults;
      syncSearchForms();
      replaceSearchParams();
      updateBookingQuote(offering);
    });
    ["booking-checkin", "booking-checkout"].forEach((id) => {
      $(`#${id}`).addEventListener("change", (event) => {
        const start = $("#booking-checkin");
        const end = $("#booking-checkout");
        if (id === "booking-checkin") {
          end.min = Booking.addDays(start.value, 1);
          if (end.value <= start.value) end.value = Booking.addDays(start.value, 1);
        }
        updateBookingQuote(offering);
      });
    });
    const bookingForm = $("#booking-form");
    const bookingPaymentChange = () => {
      const method = bookingForm.elements.paymentMethod.value;
      const walletLabel = $("#booking-wallet-reference-label");
      const walletInput = bookingForm.elements.paymentReference;
      const needsReference = ["gcash", "maya"].includes(method);
      walletLabel.hidden = !needsReference;
      walletInput.required = needsReference;
    };
    bookingForm.addEventListener("change", (event) => {
      if (event.target.name === "paymentMethod") bookingPaymentChange();
      if (event.target.name === "promoCode") updateBookingQuote(offering);
    });
    bookingForm.elements.promoCode.addEventListener("input", () => updateBookingQuote(offering));
    bookingPaymentChange();
    updateBookingQuote(offering);
    $("[data-close-modal]").focus();
  }

  function updateBookingQuote(offering) {
    const form = $("#booking-form");
    if (!form) return;
    const checkin = $("#booking-checkin").value;
    const checkout = $("#booking-checkout").value;
    const nights = Math.max(0, Booking.getNights(checkin, checkout));
    const base = Number(offering.price) * nights;
    let quote = { base, discount: 0, total: base, promoCode: "" };
    let promoError = "";
    const promoCode = String(form.elements.promoCode.value || "").trim();
    if (promoCode) {
      try {
        quote = Booking.calculateHotelPrice({
          nightlyRate: Number(offering.price), nights, rooms: 1, includeVat: false, promoCode, minimumRate: 1
        });
      } catch (error) {
        promoError = error.message;
      }
    }
    const promoErrorElement = $("#booking-promo-error");
    promoErrorElement.textContent = promoError;
    promoErrorElement.classList.toggle("hidden", !promoError);
    if (promoError) promoErrorElement.closest("details").open = true;
    const breakdown = $("#booking-live-breakdown");
    breakdown.innerHTML = `<span>${money(offering.price)} × ${nights} ${nights === 1 ? "night" : "nights"}</span>${quote.discount ? `<span>Promo ${escapeHtml(quote.promoCode)} <strong>−${money(quote.discount)}</strong></span>` : ""}<strong>Total: ${money(quote.total)}</strong>`;
    $("#booking-header-dates").textContent = stayDates(checkin, checkout);
    $("#booking-header-total").textContent = money(quote.total);
    $("#booking-confirm-button").innerHTML = `Confirm Booking (${money(quote.total)}) <span aria-hidden="true">→</span>`;
  }

  async function submitBooking(event) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const error = $("#form-error");
    const button = $("#booking-confirm-button");
    const offering = state.offerings.find((item) => item.id === activeOfferingId);
    const checkin = $("#booking-checkin").value;
    const checkout = $("#booking-checkout").value;
    const nights = Booking.getNights(checkin, checkout);
    const guests = Number(formData.get("guests"));
    const occupancyNote = `Occupancy requested: ${occupancyDetails()}.`;
    const guestNote = String(formData.get("notes") || "").trim();
    if (!offering) {
      error.textContent = "This stay is no longer available.";
      error.classList.remove("hidden");
      return;
    }
    if (!Booking.isAvailable(offering, checkin, checkout, state.bookings.concat(state.unavailableDates), guests)) {
      error.textContent = "This stay is unavailable for those dates or guest count. Update your selection and try again.";
      error.classList.remove("hidden");
      return;
    }
    let guestPhone;
    let quote;
    const paymentMethod = String(formData.get("paymentMethod") || "");
    const paymentReference = String(formData.get("paymentReference") || "").trim();
    try {
      guestPhone = Booking.validatePhilippineMobile(formData.get("guestPhone"));
      quote = Booking.calculateHotelPrice({
        nightlyRate: Number(offering.price), nights, rooms: 1, includeVat: false, promoCode: formData.get("promoCode"), minimumRate: 1
      });
    } catch (caught) {
      error.textContent = caught.message;
      error.classList.remove("hidden");
      return;
    }
    if (!["gcash", "maya", "card", "pay_at_property"].includes(paymentMethod)) {
      error.textContent = "Choose a payment preference to continue.";
      error.classList.remove("hidden");
      return;
    }
    if (["gcash", "maya"].includes(paymentMethod) && !/^[A-Za-z0-9-]{4,32}$/.test(paymentReference)) {
      error.textContent = "Enter a 4–32 character mock reference for your e-wallet selection.";
      error.classList.remove("hidden");
      return;
    }
    button.disabled = true;
    let booking;
    try {
      booking = await GatherData.createBooking({
        offeringId: activeOfferingId, checkin: $("#booking-checkin").value,
        checkout: $("#booking-checkout").value, guests: formData.get("guests"),
        notes: [occupancyNote, guestNote].filter(Boolean).join("\n"),
        guestPhone, paymentMethod,
        paymentReference: ["gcash", "maya"].includes(paymentMethod) ? paymentReference : "",
        promoCode: quote.promoCode
      });
    } catch (caught) {
      error.textContent = caught.message;
      error.classList.remove("hidden");
      button.disabled = false;
      return;
    }
    closeModal();
    finishBooking(booking);
  }

  function finishBooking(booking) {
    const index = state.bookings.findIndex((item) => item.id === booking.id);
    if (index >= 0) state.bookings[index] = booking;
    else state.bookings.push(booking);
    navigate("bookings");
    refreshSharedData().catch((refreshError) => {
      console.error("Booking was saved, but shared data could not be refreshed.", refreshError);
      showToast(`Your request was saved, but the trip list could not be refreshed: ${refreshError.message}`);
    });
    if (!GatherEmailNotifications.isConfigured()) {
      showToast("Your request was saved, but its email notification could not be sent.");
      sendGuestBookingEmail(booking.id, "request_received");
    } else {
      showToast("Your request is saved in Gather. Contact the property directly to confirm it.");
      GatherEmailNotifications.sendBookingNotification(booking).then(() => {
        showToast("Your request is saved in Gather. Contact the property directly to confirm it.");
      }).catch((notificationError) => {
        console.error("Could not send the booking email notification.", notificationError);
        showToast("Your request was saved, but its email notification could not be sent.");
      });
    }
  }

  async function sendGuestBookingEmail(bookingId, eventType) {
    try {
      const result = await GatherData.sendBookingUpdate(bookingId, eventType);
      if (result.sent) showToast("A booking update email was sent to the guest.");
    } catch (error) {
      console.error("Could not send the guest booking update email.", error);
      showToast("Booking saved, but guest email is not set up or could not be sent.");
    }
  }

  async function decideBooking(bookingId, status) {
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (!booking || booking.status !== "pending" || !["confirmed", "rejected"].includes(status)) return;
    const accepted = status === "confirmed";
    const confirmed = await requestConfirmation({
      title: accepted ? "Accept this booking request?" : "Decline this booking request?",
      message: `${accepted ? "Accept" : "Decline"} ${booking.name}’s request for ${booking.offeringName} on ${stayDates(booking.checkin, booking.checkout)}? ${accepted ? "The dates will be marked unavailable and the guest will see a clearly labelled demo-only GCash step." : "The guest will see that the request was declined."}`,
      confirmLabel: accepted ? "Accept request" : "Decline request",
      danger: !accepted
    });
    if (!confirmed) return;
    try {
      const saved = booking.propertyId
        ? await GatherData.updatePropertyBookingStatus(booking.id, status)
        : await GatherData.updateBookingStatus(booking.id, status);
      const index = state.bookings.findIndex((item) => item.id === saved.id);
      if (index >= 0) state.bookings[index] = saved;
      renderAll();
      refreshSharedData().catch((error) => {
        console.error("Booking status was saved, but shared data could not be refreshed.", error);
      });
      showToast(accepted ? "Request accepted. The guest can see the demo payment step." : "Request declined.");
      sendGuestBookingEmail(saved.id, status);
    } catch (error) {
      console.error("Could not update the booking request.", error);
      showToast(`Could not update booking: ${error.message}`);
    }
  }

  async function cancelAdminBooking(bookingId) {
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (!booking || !currentUser || currentUser.role !== "admin" ||
        !["pending", "confirmed"].includes(booking.status)) return;
    const confirmed = await requestConfirmation({
      title: "Cancel this booking?",
      message: `Cancel ${booking.name}’s ${booking.offeringName} request? The dates will be released in Gather.`,
      confirmLabel: "Cancel booking",
      danger: true
    });
    if (!confirmed) return;
    try {
      const saved = booking.propertyId
        ? await GatherData.updatePropertyBookingStatus(booking.id, "cancelled")
        : await GatherData.updateBookingAdmin({
          bookingId: booking.id, offeringId: booking.offeringId,
          checkin: booking.checkin, checkout: booking.checkout,
          guests: booking.guests, price: booking.price,
          status: "cancelled", guestName: booking.name,
          guestEmail: booking.email, notes: booking.notes
        });
      const index = state.bookings.findIndex((item) => item.id === saved.id);
      if (index >= 0) state.bookings[index] = saved;
      renderAll();
      refreshSharedData().catch((error) => {
        console.error("Booking was cancelled, but shared data could not be refreshed.", error);
        showToast(`Booking cancelled, but refresh failed: ${error.message}`);
      });
      showToast("Booking cancelled and dates released.");
      sendGuestBookingEmail(saved.id, "cancelled");
    } catch (error) {
      console.error("Could not cancel the admin booking.", error);
      showToast(`Could not cancel booking: ${error.message}`);
    }
  }

  async function simulateGcashPayment(bookingId) {
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (!booking || booking.accountId !== (currentUser && currentUser.id) ||
        booking.status !== "confirmed" || booking.paymentStatus !== "unpaid") return;
    const confirmed = await requestConfirmation({
      title: "Run the demo GCash step?",
      message: `Record a simulated payment for ${money(booking.total)}? This is only a presentation demo: it will not open GCash, charge an account, or transfer money.`,
      confirmLabel: "Simulate payment"
    });
    if (!confirmed) return;
    try {
      const saved = await GatherData.simulateGcashPayment(bookingId);
      const index = state.bookings.findIndex((item) => item.id === saved.id);
      if (index >= 0) state.bookings[index] = saved;
      renderAll();
      showToast("Demo GCash step complete. No money was transferred.");
      sendGuestBookingEmail(saved.id, "demo_paid");
    } catch (error) {
      console.error("Could not complete the demo GCash step.", error);
      showToast(`Demo payment could not be recorded: ${error.message}`);
    }
  }

  async function confirmChatBooking(details) {
    if (!currentUser || currentUser.isAnonymous) {
      window.GatherChatBookingPreferences = {
        guests: details.guests,
        dates: { checkin: details.checkin, checkout: details.checkout }
      };
      openBookingModal(details.offeringId);
      return { requiresSignIn: true };
    }

    const checkin = String(details.checkin || "");
    const checkout = String(details.checkout || "");
    const guests = Number(details.guests);
    if (!Booking.parseDate(checkin) || !Booking.parseDate(checkout) ||
        !Number.isInteger(guests) || guests < 1 || guests > 20) {
      throw new Error("Please provide valid future dates and a guest count before booking.");
    }

    const latest = await GatherData.loadData(currentUser);
    const offering = latest.offerings.find((item) => item.id === details.offeringId);
    if (!offering) throw new Error("This stay is no longer listed.");
    if (!Booking.isAvailable(
      offering, checkin, checkout, latest.bookings.concat(latest.unavailableDates), guests
    )) {
      throw new Error("This stay is no longer available for those dates. Send new dates and I’ll check again.");
    }
    const nights = Booking.getNights(checkin, checkout);
    const total = Number(offering.price) * nights;
    const confirmed = await requestConfirmation({
      title: "Save this booking request?",
      message: `Save a request for ${stayDates(checkin, checkout)} at ${offering.name} for ${nights} ${nights === 1 ? "night" : "nights"} and ${guests} ${guests === 1 ? "guest" : "guests"}? Estimated total: ${money(total)}. This request is saved in Gather, not sent to the property. Contact the property directly to confirm availability and terms.`,
      confirmLabel: "Save request"
    });
    if (!confirmed) return { cancelled: true };

    const booking = await GatherData.createBooking({
      offeringId: offering.id, checkin, checkout, guests, notes: ""
    });
    finishBooking(booking);
    return booking;
  }
  window.GatherChatActions = Object.freeze({ confirmBooking: confirmChatBooking });

  function closeModal() {
    elements.modal.classList.add("hidden");
    elements.modal.setAttribute("aria-hidden", "true");
    $(".modal", elements.modal).classList.remove("auth-modal", "checkout-modal");
    $("#modal-sticky-footer").hidden = true;
    $("#modal-sticky-footer").innerHTML = "";
    elements.modal.classList.remove("auth-backdrop");
    document.body.classList.remove("modal-open");
    if (propertyPickerMap) {
      propertyPickerMap.remove();
      propertyPickerMap = null;
      propertyPickerMarker = null;
    }
    if (listingImagePreviewUrl) {
      URL.revokeObjectURL(listingImagePreviewUrl);
      listingImagePreviewUrl = null;
    }
    activeOfferingId = null;
    editingOfferingId = null;
  }

  function setPropertyPickerLocation(latitude, longitude) {
    const latitudeField = $('[name="latitude"]', elements.modalContent);
    const longitudeField = $('[name="longitude"]', elements.modalContent);
    const message = $("#property-map-message");
    latitudeField.value = Number(latitude).toFixed(5);
    longitudeField.value = Number(longitude).toFixed(5);
    if (!propertyPickerMarker) {
      propertyPickerMarker = window.L.marker([latitude, longitude]).addTo(propertyPickerMap);
    } else {
      propertyPickerMarker.setLatLng([latitude, longitude]);
    }
    message.textContent = `Pin selected: ${latitudeField.value}, ${longitudeField.value}.`;
  }

  function initializePropertyPickerMap(value) {
    const mapElement = $("#property-location-map");
    const message = $("#property-map-message");
    if (propertyPickerMap) propertyPickerMap.remove();
    if (!window.L) {
      message.textContent = "The map needs an internet connection. You can enter coordinates above instead.";
      return;
    }
    const hasLocation = value.latitude !== null && value.latitude !== undefined &&
      value.longitude !== null && value.longitude !== undefined &&
      Number.isFinite(Number(value.latitude)) && Number.isFinite(Number(value.longitude));
    const center = hasLocation ? [Number(value.latitude), Number(value.longitude)] : [12.5, 122];
    propertyPickerMap = window.L.map(mapElement, {
      scrollWheelZoom: true,
      minZoom: 5,
      maxZoom: 15,
      maxBounds: philippinesBounds,
      maxBoundsViscosity: 1
    }).setView(center, hasLocation ? 12 : 5);
    const tiles = window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      minZoom: 5,
      maxZoom: 15,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(propertyPickerMap);
    tiles.on("tileerror", () => { message.textContent = "Map tiles could not load. Check your internet connection or enter coordinates above."; });
    propertyPickerMap.on("click", (event) => setPropertyPickerLocation(event.latlng.lat, event.latlng.lng));
    if (hasLocation) {
      propertyPickerMarker = window.L.marker(center).addTo(propertyPickerMap);
      message.textContent = "Tap to move the approximate public pin. Drag to pan; scroll or pinch to zoom.";
    } else {
      message.textContent = "Tap to drop a pin. Drag to pan; scroll or pinch to zoom.";
    }
    window.setTimeout(() => propertyPickerMap && propertyPickerMap.invalidateSize(), 0);
  }

  function openOfferingForm(offering) {
    if (!currentUser || !["host", "admin"].includes(currentUser.role)) {
      openAuthModal("signin", "host", { type: "manage" });
      return;
    }
    $(".modal", elements.modal).classList.remove("auth-modal");
    elements.modal.classList.remove("auth-backdrop");
    editingOfferingId = offering ? offering.id : null;
    const chatDraft = window.GatherChatListingDraft;
    const value = offering || { name: "", category: "Island stays", description: "", location: "", price: 5000, rating: 4.6, reviews: 0, guests: 2, bedrooms: 1, bathrooms: 1, icon: "⌂", image: "photo-1510414842594-a61c69b5ae57", badge: "A favorite", amenities: [], days: [0, 1, 2, 3, 4, 5, 6], minimumNights: 1, ...(chatDraft || {}) };
    if (chatDraft) window.GatherChatListingDraft = null;
    const listingLabel = currentUser.role === "admin" ? "LISTING DETAILS" : offering ? "YOUR LISTING" : "A NEW PLACE";
    elements.modalContent.innerHTML = `<div class="modal-heading form-modal-heading"><span class="modal-kicker">GATHER ${currentUser.role === "admin" ? "ADMIN" : "HOSTS"} · ${listingLabel}</span><h2 id="modal-title">${offering ? "A little" : "Put your place"} <em>${offering ? "update." : "on the map."}</em></h2><p>Share the details guests need to find their way to you.</p></div>
    <form class="offering-form" id="offering-form"><div class="form-grid"><label>Place name<input name="name" required maxlength="80" value="${escapeHtml(value.name)}" placeholder="e.g. A Little House in the Islands"></label><label>Stay type<select name="category">${["Island stays", "Beachfront stays", "Mountain escapes", "City hotels", "Serviced apartments", "Heritage inns", "Farm stays", "City hideaways", "Nature retreats", "Other"].map((item) => `<option${item === value.category ? " selected" : ""}>${item}</option>`).join("")}</select></label></div>
      <label>Description<textarea name="description" rows="2" required maxlength="240" placeholder="What makes it feel like yours?">${escapeHtml(value.description)}</textarea></label>
      <label>Location<input name="location" required maxlength="100" value="${escapeHtml(value.location)}" placeholder="Island, town, province"></label>
      <div class="listing-image-field"><label>Property photo <span class="field-help">JPG, PNG, or WebP · up to 5 MB</span><input name="imageFile" type="file" accept="image/jpeg,image/png,image/webp"${offering ? "" : " required"}></label><img id="listing-image-preview" src="${photoUrl(value.image, 420)}" alt="Property photo preview"></div>
      <fieldset class="location-picker-fieldset"><legend>Pin the approximate location <span class="field-help">This location is shown publicly to guests</span></legend><div class="form-grid"><label>Latitude<input name="latitude" type="number" min="4" max="22" step=".00001" value="${value.latitude !== undefined && value.latitude !== null && Number.isFinite(Number(value.latitude)) ? Number(value.latitude) : ""}" placeholder="Choose on map"></label><label>Longitude<input name="longitude" type="number" min="115" max="128" step=".00001" value="${value.longitude !== undefined && value.longitude !== null && Number.isFinite(Number(value.longitude)) ? Number(value.longitude) : ""}" placeholder="Choose on map"></label></div><div id="property-location-map" role="application" aria-label="Choose your property's approximate location on the Philippines map"></div><p id="property-map-message" class="field-help" aria-live="polite">Tap the map to drop a pin. You can adjust it by tapping again.</p></fieldset>
      <div class="form-grid listing-stats"><label>Price per night (PHP)<input name="price" type="number" min="100" max="999999" step="100" required value="${Number(value.price)}"></label><label>Guests<input name="guests" type="number" min="1" max="20" required value="${Number(value.guests)}"></label><label>Min. nights<input name="minimumNights" type="number" min="1" max="30" required value="${Number(value.minimumNights || 1)}"></label></div>
      <div class="form-grid listing-stats"><label>Bedrooms<input name="bedrooms" type="number" min="0" max="30" required value="${Number(value.bedrooms || 1)}"></label><label>Bathrooms<input name="bathrooms" type="number" min="1" max="30" required value="${Number(value.bathrooms || 1)}"></label><label>Rating (out of 5)<input name="rating" type="number" min="1" max="5" step=".1" required value="${Number(value.rating || 4.6)}"></label></div>
      <label>Amenities <span class="field-help">Separate with commas</span><input name="amenities" maxlength="160" value="${escapeHtml((value.amenities || []).join(", "))}" placeholder="Sea view, kitchen, garden"></label>
      <fieldset class="days-fieldset"><legend>Available check-in days</legend><div class="day-checkboxes">${Booking.DAY_NAMES.map((day, index) => `<label><input type="checkbox" name="days" value="${index}"${value.days.includes(index) ? " checked" : ""}><span>${day.slice(0, 1)}</span><small>${day.slice(0, 3)}</small></label>`).join("")}</div></fieldset>
      <p class="form-error hidden" id="form-error" role="alert"></p><div class="confirm-row"><span class="form-hint">Saved across devices.</span><button class="button button-dark" type="submit">${offering ? "Save changes" : "List this place"} <span aria-hidden="true">→</span></button></div></form>`;
    elements.modal.classList.remove("hidden");
    elements.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    $("#offering-form").addEventListener("submit", submitOffering);
    ["latitude", "longitude"].forEach((coordinate) => {
      $(`[name="${coordinate}"]`).addEventListener("change", () => {
        const latitude = Number($('[name="latitude"]').value);
        const longitude = Number($('[name="longitude"]').value);
        if (Number.isFinite(latitude) && latitude >= 4 && latitude <= 22 &&
          Number.isFinite(longitude) && longitude >= 115 && longitude <= 128 && propertyPickerMap) {
          setPropertyPickerLocation(latitude, longitude);
        }
      });
    });
    $('[name="imageFile"]').addEventListener("change", (event) => {
      const file = event.currentTarget.files[0];
      const error = $("#form-error");
      if (!file) return;
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
        event.currentTarget.value = "";
        error.textContent = "Choose a JPG, PNG, or WebP image smaller than 5 MB.";
        error.classList.remove("hidden");
        return;
      }
      error.classList.add("hidden");
      if (listingImagePreviewUrl) URL.revokeObjectURL(listingImagePreviewUrl);
      listingImagePreviewUrl = URL.createObjectURL(file);
      $("#listing-image-preview").src = listingImagePreviewUrl;
    });
    initializePropertyPickerMap(value);
    $("[data-close-modal]").focus();
  }

  async function submitOffering(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const days = data.getAll("days").map(Number);
    const error = $("#form-error");
    if (!days.length) {
      error.textContent = "Choose at least one check-in day.";
      error.classList.remove("hidden");
      return;
    }
    const imageFile = data.get("imageFile");
    if (imageFile && imageFile.size > 5 * 1024 * 1024) {
      error.textContent = "Choose an image smaller than 5 MB.";
      error.classList.remove("hidden");
      return;
    }
    if (!editingOfferingId && (!imageFile || !imageFile.size)) {
      error.textContent = "Attach a property photo before listing this place.";
      error.classList.remove("hidden");
      return;
    }
    const latitude = data.get("latitude") === "" ? null : Number(data.get("latitude"));
    const longitude = data.get("longitude") === "" ? null : Number(data.get("longitude"));
    if (latitude === null || longitude === null ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < 4 || latitude > 22 || longitude < 115 || longitude > 128) {
      error.textContent = "Tap the map to pin your place in the Philippines, or enter valid coordinates.";
      error.classList.remove("hidden");
      return;
    }
    const previous = state.offerings.find((item) => item.id === editingOfferingId);
    const updated = {
      id: editingOfferingId || `stay-${window.crypto.randomUUID()}`, ownerId: previous ? previous.ownerId : currentUser.id, name: data.get("name").trim(), category: data.get("category"),
      description: data.get("description").trim(), location: data.get("location").trim(), image: previous ? previous.image : "", latitude, longitude,
      price: Number(data.get("price")), guests: Number(data.get("guests")), bedrooms: Number(data.get("bedrooms")),
      bathrooms: Number(data.get("bathrooms")), minimumNights: Number(data.get("minimumNights")), rating: Number(data.get("rating")),
      reviews: previous ? previous.reviews : 0, icon: previous ? previous.icon : "⌂", badge: previous ? previous.badge : "A new favorite",
      amenities: data.get("amenities").split(",").map((item) => item.trim()).filter(Boolean), days
    };
    const submit = $('button[type="submit"]', event.currentTarget);
    const confirmed = await requestConfirmation({
      title: previous ? "Save listing changes?" : "Publish this property?",
      message: `${previous ? "Save your updates to" : "Publish"} “${updated.name}” in ${updated.location} at ${money(updated.price)} per night? ${imageFile && imageFile.size ? "The attached property photo will be uploaded." : ""} Your listing will be visible to Gather visitors.`,
      confirmLabel: previous ? "Save changes" : "Publish listing"
    });
    if (!confirmed) return;
    submit.disabled = true;
    let uploadedImage = null;
    try {
      if (imageFile && imageFile.size) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(imageFile.type)) {
          throw new Error("Choose a JPG, PNG, or WebP image.");
        }
        uploadedImage = await GatherData.uploadListingImage(imageFile, currentUser.id, updated.id);
        updated.image = uploadedImage.url;
      } else if (previous) {
        updated.image = previous.image;
      }
      const saved = await GatherData.saveOffering(updated);
      closeModal();
      if (previous) state.offerings[state.offerings.indexOf(previous)] = saved;
      else state.offerings.unshift(saved);
      renderAll();
      refreshSharedData().catch((refreshError) => {
        console.error("Listing was saved, but shared data could not be refreshed.", refreshError);
        showToast(`Place saved, but refresh failed: ${refreshError.message}`);
      });
      showToast(previous ? "Place details updated." : "Your place is ready to find its people.");
    } catch (caught) {
      if (uploadedImage) {
        try {
          await GatherData.deleteListingImage(uploadedImage.path);
        } catch (cleanupError) {
          console.error("Could not remove the unused uploaded listing photo.", cleanupError);
        }
      }
      error.textContent = caught.message;
      error.classList.remove("hidden");
      submit.disabled = false;
    }
  }

  async function removeOffering(id) {
    const offering = state.offerings.find((item) => item.id === id);
    if (!offering || !currentUser || (currentUser.role !== "admin" && offering.ownerId !== currentUser.id)) return;
    const activeBookings = state.bookings.filter((booking) => booking.offeringId === id && booking.status !== "cancelled");
    const confirmed = await requestConfirmation({
      title: "Remove this listing?",
      message: activeBookings.length
        ? `Remove “${offering.name}”? This will also cancel ${activeBookings.length} active booking request${activeBookings.length === 1 ? "" : "s"} and guests will no longer be able to request this place.`
        : `Remove “${offering.name}” from your listings? Guests will no longer be able to book it.`,
      confirmLabel: "Remove listing",
      danger: true
    });
    if (!confirmed) return;
    try {
      await GatherData.deleteOffering(id);
      state.offerings.splice(state.offerings.indexOf(offering), 1);
      state.bookings.forEach((booking) => {
        if (booking.offeringId === id && booking.status !== "cancelled") booking.status = "cancelled";
      });
      renderAll();
      refreshSharedData().catch((refreshError) => {
        console.error("Place was removed, but shared data could not be refreshed.", refreshError);
        showToast(`Place removed, but refresh failed: ${refreshError.message}`);
      });
      showToast("Place removed.");
    } catch (error) {
      console.error("Could not remove the Gather listing.", error);
      showToast(`Could not remove place: ${error.message}`);
    }
  }

  async function removeHotelProperty(id) {
    const offering = state.offerings.find((item) => item.propertyId === id);
    if (!offering || !offering.property || !currentUser ||
        (currentUser.role !== "admin" && offering.property.hostId !== currentUser.id)) return;
    const activeBookings = state.bookings.filter((booking) =>
      booking.offeringId === offering.id && ["pending", "confirmed"].includes(booking.status)
    );
    const confirmed = await requestConfirmation({
      title: "Delete this property?",
      message: activeBookings.length
        ? `Delete “${offering.name}”? This will cancel ${activeBookings.length} active booking${activeBookings.length === 1 ? "" : "s"} and archive the property. Booking history will be preserved.`
        : `Delete “${offering.name}” and archive it from public listings? Existing booking history will be preserved.`,
      confirmLabel: "Delete property",
      danger: true
    });
    if (!confirmed) return;
    try {
      await GatherData.deleteProperty(id);
      await refreshSharedData();
      showToast("Property archived; booking history is preserved.");
    } catch (error) {
      console.error("Could not delete the Gather property.", error);
      showToast(`Could not delete property: ${error.message}`);
    }
  }

  async function cancelBooking(id) {
    const booking = state.bookings.find((item) => item.id === id);
    if (!booking || !currentUser || booking.accountId !== currentUser.id || booking.status === "cancelled") return;
    const confirmed = await requestConfirmation({
      title: "Cancel this booking?",
      message: `Cancel your ${booking.nights}-night stay at ${booking.offeringName}, ${stayDates(booking.checkin, booking.checkout)}? This cannot be undone, and the dates will become available again.`,
      confirmLabel: "Cancel booking",
      danger: true
    });
    if (!confirmed) return;
    try {
      const saved = await GatherData.cancelBooking(id);
      Object.assign(booking, saved);
      availabilitySearchKey = "";
      propertyAvailability.clear();
      renderAll();
      refreshSharedData().catch((refreshError) => {
        console.error("Reservation was cancelled, but shared data could not be refreshed.", refreshError);
        showToast(`Reservation cancelled, but refresh failed: ${refreshError.message}`);
      });
      showToast("Reservation cancelled. Those dates are available again.");
      if (booking.propertyId) {
        if (GatherEmailNotifications.isCancellationConfigured()) {
          GatherEmailNotifications.sendCancellationNotice(booking).catch((emailError) => {
            console.error("Could not send the guest cancellation notice.", emailError);
            showToast("Booking cancelled, but the guest cancellation email could not be sent.");
          });
        } else {
          sendGuestBookingEmail(booking.id, "cancelled");
        }
        const offering = state.offerings.find((item) => item.propertyId === booking.propertyId);
        if (offering && !offering.property.isSample) {
          GatherData.sendBookingUpdate(booking.id, "host_booking_cancelled").catch((emailError) => {
            console.error("Could not send the host cancellation alert.", emailError);
            showToast("Booking cancelled, but the host cancellation email could not be sent.");
          });
        }
      } else {
        sendGuestBookingEmail(booking.id, "cancelled");
      }
    } catch (error) {
      console.error("Could not cancel the Gather booking request.", error);
      showToast(`Could not cancel booking request: ${error.message}`);
    }
  }

  function renderAll() {
    renderCategories();
    renderOfferings();
    renderFeaturedOfferings();
    renderRecentlyViewed();
    renderBookings();
    renderManager();
    if (activeTab === "place") {
      const selectedOffering = state.offerings.find((offering) => offering.id === selectedOfferingId);
      if (selectedOffering) renderPlaceDetails(selectedOffering);
      else navigate("search");
    }
  }

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.matches(".stay-search-form")) {
      event.preventDefault();
      searchTerm = $('[data-search-field="destination"]', form).value.trim();
      selectedCategory = "All stays";
      syncSearchForms();
      navigate("search");
      return;
    }
    if (form.id === "booking-reference-form") {
      event.preventDefault();
      bookingReferenceSearch = String(new FormData(form).get("reference") || "").trim().toUpperCase();
      bookingFilter = "upcoming";
      renderBookings();
      return;
    }
    if (form.id === "profile-settings-form") {
      event.preventDefault();
      return saveProfileSettings(form);
    }
    if (form.id === "hotel-checkout-form") return submitHotelCheckout(event);
    if (form.id === "hotel-property-form") {
      event.preventDefault();
      return saveHotelPropertyForm(form);
    }
    if (form.id === "hotel-room-form") {
      event.preventDefault();
      return saveHotelRoomForm(form);
    }
    if (form.id === "hotel-review-form") {
      event.preventDefault();
      const data = new FormData(form);
      const error = $("#hotel-review-error");
      const submit = $('button[type="submit"]', form);
      submit.disabled = true;
      error.classList.add("hidden");
      try {
        const booking = state.bookings.find((item) => item.id === form.dataset.bookingId);
        if (!booking || booking.accountId !== currentUser.id || booking.status !== "confirmed" || booking.checkout >= today) {
          throw new Error("This review is not eligible for submission.");
        }
        await GatherData.createReview({
          bookingId: booking.id, propertyId: booking.propertyId, userId: currentUser.id,
          reviewerName: currentUser.name,
          rating: Number(data.get("rating")), cleanliness: Number(data.get("cleanliness")),
          location: Number(data.get("location")), value: Number(data.get("value")),
          service: Number(data.get("service")), comment: String(data.get("comment")).trim()
        });
        closeModal();
        showToast("Review submitted for moderation.");
      } catch (caught) {
        error.textContent = caught.message;
        error.classList.remove("hidden");
        submit.disabled = false;
      }
    }
  });

  document.addEventListener("input", (event) => {
    if (event.target.closest("#hotel-checkout-form")) updateHotelReceipt(event.target.form);
    if (event.target.id === "admin-property-search" && currentUser && currentUser.role === "admin") {
      adminPropertySearch = event.target.value.trim();
      adminPropertyPage = 1;
      renderPropertyTable(state.offerings, true);
    }
    if (event.target.id === "admin-booking-search" && currentUser && currentUser.role === "admin") {
      adminBookingSearch = event.target.value.trim();
      renderManagerBookings(state.offerings, true);
    }
  });
  document.addEventListener("change", (event) => {
    const form = event.target.closest("#hotel-checkout-form");
    if (form) {
      const paymentMethod = form.querySelector('input[name="paymentMethod"]:checked');
      const walletField = $("#wallet-reference-label");
      const walletInput = form.elements.paymentReference;
      const isWallet = paymentMethod && ["gcash", "maya"].includes(paymentMethod.value);
      walletField.hidden = !isWallet;
      walletInput.required = Boolean(isWallet);
      updateHotelReceipt(form);
    }
    if (event.target.id === "admin-property-type" && currentUser && currentUser.role === "admin") {
      adminPropertyType = event.target.value;
      adminPropertyPage = 1;
      renderPropertyTable(state.offerings, true);
    }
    if (event.target.id === "region-filter") {
      selectedRegion = event.target.value;
      renderOfferings();
    }
    if (event.target.matches("[data-amenity-filter]")) {
      if (event.target.checked) selectedAmenities.add(event.target.value);
      else selectedAmenities.delete(event.target.value);
      renderOfferings();
    }
    if (event.target.matches("[data-payment-filter]")) {
      if (event.target.checked) selectedPaymentMethods.add(event.target.value);
      else selectedPaymentMethods.delete(event.target.value);
      renderOfferings();
    }
  });

  $$(".welcome-check-row .welcome-check-input").forEach((input) => {
    input.addEventListener("change", syncWelcomeChecklist);
  });
  $("#welcome-acknowledge-all").addEventListener("change", (event) => {
    $$(".welcome-check-row .welcome-check-input").forEach((input) => {
      input.checked = event.currentTarget.checked;
    });
    syncWelcomeChecklist();
  });
  $("#welcome-dismiss").addEventListener("click", () => {
    if (!$("#welcome-dismiss").disabled) dismissWelcomeGate();
  });
  $("#theme-toggle").addEventListener("click", () => {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    savedThemePreference = nextTheme;
    applyTheme(nextTheme);
    try {
      window.localStorage.setItem(themeStorageKey, nextTheme);
    } catch (error) {
      console.warn("Could not save the Gather theme preference.", error);
      showToast("Theme changed, but this browser could not save your preference.");
    }
  });
  document.addEventListener("error", (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.classList.contains("booking-photo") ||
        image.dataset.fallbackApplied) return;
    image.dataset.fallbackApplied = "true";
    image.src = "assets/stays/two-seasons-coron-island.jpg";
  }, true);
  function setTripChatOpen(isOpen) {
    const panel = $("#trip-chat-panel");
    const launcher = $("#floating-chat-launcher");
    panel.hidden = !isOpen;
    launcher.setAttribute("aria-expanded", String(isOpen));
    if (isOpen) window.requestAnimationFrame(() => $("#trip-chat-prompt").focus());
    else launcher.focus();
  }
  $("#floating-chat-launcher").addEventListener("click", () => {
    setTripChatOpen($("#trip-chat-panel").hidden);
  });
  $("#chat-panel-close").addEventListener("click", () => setTripChatOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("#trip-chat-panel").hidden &&
        !document.body.classList.contains("modal-open") &&
        !document.body.classList.contains("welcome-gate-open") &&
        !document.body.classList.contains("map-open")) {
      setTripChatOpen(false);
    }
  });
  $("#sort-select").addEventListener("change", (event) => {
    sortMode = event.currentTarget.value;
    renderOfferings();
  });
  $("#results-view-toggle").addEventListener("click", (event) => {
    const button = event.target.closest("[data-view-mode]");
    if (!button) return;
    resultsViewMode = button.dataset.viewMode;
    $("#results-view-toggle").querySelectorAll("[data-view-mode]").forEach((option) => {
      const selected = option === button;
      option.classList.toggle("selected", selected);
      option.setAttribute("aria-pressed", String(selected));
    });
    renderOfferings();
  });
  $("#max-price-filter").addEventListener("input", (event) => {
    maxPrice = Number(event.target.value);
    $("#max-price-label").textContent = money(maxPrice);
    renderOfferings();
  });
  $("#rating-filters").addEventListener("click", (event) => {
    const button = event.target.closest("[data-rating-filter]");
    if (!button) return;
    minRating = Number(button.dataset.ratingFilter);
    $$("#rating-filters [data-rating-filter]").forEach((option) => {
      const selected = option === button;
      option.classList.toggle("selected", selected);
      option.setAttribute("aria-pressed", String(selected));
    });
    renderOfferings();
  });
  $("#saved-only-filter").addEventListener("change", (event) => {
    savedOnly = event.currentTarget.checked;
    renderOfferings();
  });
  const stayFilterSidebar = $(".stay-filter-sidebar");
  $$(".stay-filter-sidebar .filter-disclosure").forEach((disclosure) => {
    disclosure.addEventListener("toggle", () => {
      if (!disclosure.open || !document.body.classList.contains("stays-view-active")) return;
      window.requestAnimationFrame(() => {
        const overflow = disclosure.getBoundingClientRect().bottom - stayFilterSidebar.getBoundingClientRect().bottom;
        if (overflow > 0) stayFilterSidebar.scrollTop += overflow;
      });
    });
  });
  function setMapExpanded(expanded) {
    const layout = $("#stay-results-layout");
    const mapSection = $(".stay-map-section");
    const mapColumn = $("#expanded-map-column");
    const mapPreviewSlot = $("#map-preview-slot");
    const mapActions = $(".map-heading-actions");
    const expandButton = $("#expand-map");
    if (expanded) {
      mapColumn.append(mapSection);
      mapActions.append(expandButton);
    } else {
      mapPreviewSlot.append(mapSection, expandButton);
    }
    mapColumn.hidden = !expanded;
    layout.classList.toggle("map-expanded", expanded);
    document.body.classList.toggle("map-open", expanded);
    if (stayMap) stayMap.scrollWheelZoom[expanded ? "enable" : "disable"]();
    stayMarkers.forEach((marker) => {
      const popup = marker.getPopup();
      if (popup) popup.options.autoPan = expanded;
    });
    expandButton.setAttribute("aria-expanded", String(expanded));
    expandButton.setAttribute("aria-label", expanded ? "Close map" : "Expand map");
    expandButton.innerHTML = expanded ? "Close map <span aria-hidden=\"true\">×</span>" : "<svg class=\"map-eye-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z\"></path><circle cx=\"12\" cy=\"12\" r=\"3\"></circle></svg><span>Expand map</span>";
    $("#map-heading-kicker").textContent = expanded ? "INTERACTIVE MAP" : resultsViewMode === "map" ? "RESULTS MAP" : "MAP PREVIEW";
    $("#stay-map-title").textContent = "Stays near your search";
    window.setTimeout(() => {
      if (stayMap) {
        stayMap.invalidateSize({ pan: false });
      }
    }, 250);
  }
  $("#expand-map").addEventListener("click", () => {
    setMapExpanded(!$("#stay-results-layout").classList.contains("map-expanded"));
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && $("#stay-results-layout").classList.contains("map-expanded")) {
      setMapExpanded(false);
      $("#expand-map").focus();
    }
  });
  function resetSidebarFilters() {
    $("#max-price-filter").value = "50000";
    $("#max-price-label").textContent = money(50000);
    maxPrice = 50000;
    minRating = 0;
    selectedCategory = "All stays";
    savedOnly = false;
    selectedRegion = "";
    selectedAmenities.clear();
    selectedPaymentMethods.clear();
    $("#region-filter").value = "";
    $("#saved-only-filter").checked = false;
    $$("#rating-filters [data-rating-filter]").forEach((option) => {
      const selected = option.dataset.ratingFilter === "0";
      option.classList.toggle("selected", selected);
      option.setAttribute("aria-pressed", String(selected));
    });
    $$("[data-amenity-filter], [data-payment-filter]").forEach((input) => { input.checked = false; });
  }
  $("#reset-stay-filters").addEventListener("click", () => {
    resetSidebarFilters();
    renderCategories();
    renderOfferings();
  });
  $("#clear-filters").addEventListener("click", () => {
    resetSidebarFilters();
    searchTerm = "";
    searchAdults = 2;
    searchChildren = 0;
    searchRooms = 1;
    searchGuests = searchAdults + searchChildren;
    syncSearchForms();
    renderCategories();
    renderOfferings();
    replaceSearchParams();
  });
  $$(".destination-card").forEach((card) => card.addEventListener("click", () => {
    searchTerm = card.dataset.destination;
    syncSearchForms();
    navigate("search");
  }));
  document.addEventListener("click", async (event) => {
    const showAmenities = event.target.closest("[data-show-all-amenities]");
    if (showAmenities) {
      const property = state.offerings.find((offering) => offering.propertyId === showAmenities.dataset.showAllAmenities)?.property;
      if (!property) return;
      elements.modal.classList.remove("auth-backdrop", "auth-modal");
      elements.modalContent.innerHTML = `<div class="modal-heading"><span class="modal-kicker">PROPERTY DETAILS</span><h2 id="modal-title">All <em>amenities.</em></h2><p>${escapeHtml(property.name)}</p></div><ul class="hotel-amenity-grid hotel-amenity-modal-list">${(property.amenities || []).filter(Boolean).map((amenity) => `<li><span aria-hidden="true">✓</span>${escapeHtml(amenity)}</li>`).join("")}</ul><button type="button" class="button button-outline" data-close-modal>Close</button>`;
      elements.modal.classList.remove("hidden");
      elements.modal.setAttribute("aria-hidden", "false");
      document.body.classList.add("modal-open");
      return;
    }
    const promoCopy = event.target.closest("[data-copy-promo]");
    if (promoCopy) {
      const code = promoCopy.dataset.copyPromo;
      try {
        if (await copyPromoCode(code)) showToast(`${code} copied. Add it at checkout.`);
        else {
          selectPromoText(promoCopy);
          showToast(`Copy is blocked here. ${code} is selected; press Ctrl+C.`);
        }
      } catch (error) {
        console.error("Could not copy the Gather promo code.", error);
        selectPromoText(promoCopy);
        showToast(`Copy is blocked here. ${code} is selected; press Ctrl+C.`);
      }
      return;
    }
    const bookingTab = event.target.closest("[data-booking-filter]");
    if (bookingTab) {
      bookingFilter = bookingTab.dataset.bookingFilter;
      if (bookingFilter !== "wishlist") bookingReferenceSearch = "";
      renderBookings();
      return;
    }
    if (event.target.closest("#clear-booking-reference")) {
      bookingReferenceSearch = "";
      renderBookings();
      return;
    }
    const adminBookingTab = event.target.closest("[data-admin-booking-filter]");
    const adminTab = event.target.closest("[data-admin-tab]");
    if (adminTab && currentUser && currentUser.role === "admin") {
      adminActiveTab = adminTab.dataset.adminTab;
      $$("[data-admin-tab]").forEach((button) => {
        const selected = button === adminTab;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-selected", String(selected));
      });
      $("#admin-properties-panel").hidden = adminActiveTab !== "properties";
      $("#admin-bookings-panel").hidden = adminActiveTab !== "bookings";
      return;
    }
    if (adminBookingTab) {
      adminBookingFilter = adminBookingTab.dataset.adminBookingFilter;
      $$("[data-admin-booking-filter]").forEach((button) => {
        const selected = button === adminBookingTab;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-selected", String(selected));
      });
      renderManagerBookings(state.offerings, true);
      return;
    }
    const destinationPill = event.target.closest("[data-destination]");
    if (destinationPill && !destinationPill.classList.contains("destination-card")) {
      searchTerm = destinationPill.dataset.destination;
      selectedCategory = "All stays";
      syncSearchForms();
      navigate("search");
      return;
    }
    const selectRoomButton = event.target.closest("[data-select-room]");
    if (selectRoomButton) return selectHotelRoom(selectRoomButton.dataset.propertyId, selectRoomButton.dataset.selectRoom);
    const roomButton = event.target.closest("[data-book-room]");
    if (roomButton) {
      return openHotelCheckout(roomButton.dataset.propertyId, roomButton.dataset.bookRoom);
    }
    const viewVoucher = event.target.closest("[data-view-voucher]");
    if (viewVoucher) {
      voucherBookingId = viewVoucher.dataset.viewVoucher;
      return navigate("voucher");
    }
    const reviewButton = event.target.closest("[data-write-review]");
    if (reviewButton) return openReviewForm(reviewButton.dataset.writeReview);
    const galleryImage = event.target.closest("[data-gallery-index]");
    if (galleryImage) return showLightbox(Number(galleryImage.dataset.galleryIndex));
    if (event.target.closest(".lightbox-close") || event.target === $("#property-lightbox")) {
      closeLightbox();
      return;
    }
    if (event.target.closest(".lightbox-prev")) return showLightbox(lightboxIndex - 1);
    if (event.target.closest(".lightbox-next")) return showLightbox(lightboxIndex + 1);
    if (event.target.closest("[data-print-voucher]")) {
      window.print();
      return;
    }
    if (event.target.closest("#add-hotel-property")) return openHotelPropertyForm();
    const manageRooms = event.target.closest("[data-manage-rooms]");
    if (manageRooms) return openHotelInventoryManager(manageRooms.dataset.manageRooms, manageRooms.dataset.offeringId);
    const propertyPage = event.target.closest("[data-admin-property-page]");
    if (propertyPage && currentUser && currentUser.role === "admin") {
      adminPropertyPage += propertyPage.dataset.adminPropertyPage === "next" ? 1 : -1;
      renderPropertyTable(state.offerings, true);
      return;
    }
    const editHotel = event.target.closest("[data-edit-hotel]");
    if (editHotel) {
      const property = state.offerings.find((item) => item.propertyId === editHotel.dataset.editHotel);
      if (property && (currentUser.role === "admin" || property.ownerId === currentUser.id)) return openHotelPropertyForm(property.property);
      return;
    }
    const addRoom = event.target.closest("[data-add-room]");
    if (addRoom) return openHotelRoomForm(addRoom.dataset.addRoom);
    const editRoom = event.target.closest("[data-edit-room]");
    if (editRoom) {
      const property = state.offerings.find((item) => item.propertyId === editRoom.dataset.propertyId);
      const room = property && property.property.rooms.find((item) => item.id === editRoom.dataset.editRoom);
      if (property && room && (currentUser.role === "admin" || property.ownerId === currentUser.id)) return openHotelRoomForm(property.propertyId, room);
      return;
    }
    if (!event.target.closest("[data-date-range-control]")) {
      $$(".date-picker-popover:not([hidden])").forEach((popover) => closeDatePicker(popover, false, false));
    }
    if (!event.target.closest("[data-occupancy-control]")) {
      $$(".occupancy-popover:not([hidden])").forEach((popover) => closeOccupancyPopover(popover, false));
    }
    const dateToggle = event.target.closest("[data-date-toggle]");
    if (dateToggle) {
      const control = dateToggle.closest("[data-date-range-control]");
      const popover = $(".date-picker-popover", control);
      const isOpen = !popover.hidden;
      $$(".date-picker-popover:not([hidden])").forEach((openPopover) => closeDatePicker(openPopover, false, false));
      if (!isOpen) {
        draftCheckin = searchCheckin;
        draftCheckout = searchCheckout;
        selectingCheckout = false;
        const selectedDate = Booking.parseDate(searchCheckin);
        calendarMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
        popover.hidden = false;
        dateToggle.setAttribute("aria-expanded", "true");
        renderDatePicker(control);
      }
      return;
    }
    const dateMonthStep = event.target.closest("[data-date-month-step]");
    if (dateMonthStep) {
      const control = dateMonthStep.closest("[data-date-range-control]");
      const step = Number(dateMonthStep.dataset.dateMonthStep);
      const minMonth = Booking.parseDate(minDate);
      const previousMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + step, 1);
      if (step > 0 || previousMonth.getFullYear() > minMonth.getFullYear() ||
          (previousMonth.getFullYear() === minMonth.getFullYear() && previousMonth.getMonth() >= minMonth.getMonth())) {
        calendarMonth = previousMonth;
        renderDatePicker(control);
      }
      return;
    }
    const dateChoice = event.target.closest("[data-date-value]");
    if (dateChoice) {
      const control = dateChoice.closest("[data-date-range-control]");
      const selectedDate = dateChoice.dataset.dateValue;
      if (!draftCheckin || !selectingCheckout || selectedDate <= draftCheckin) {
        draftCheckin = selectedDate;
        draftCheckout = "";
        selectingCheckout = true;
      } else {
        draftCheckout = selectedDate;
        selectingCheckout = false;
      }
      renderDatePicker(control);
      return;
    }
    const dateDone = event.target.closest("[data-date-done]");
    if (dateDone) {
      closeDatePicker(document.getElementById(`date-picker-${dateDone.dataset.dateDone}`), true, true);
      return;
    }
    const occupancyToggle = event.target.closest("[data-occupancy-toggle]");
    if (occupancyToggle) {
      const popover = document.getElementById(`occupancy-popover-${occupancyToggle.dataset.occupancyToggle}`);
      if (!popover) return;
      const isOpen = !popover.hidden;
      $$(".occupancy-popover:not([hidden])").forEach((openPopover) => closeOccupancyPopover(openPopover, false));
      if (!isOpen) {
        popover.hidden = false;
        occupancyToggle.setAttribute("aria-expanded", "true");
      }
      return;
    }
    const occupancyChange = event.target.closest("[data-occupancy-change]");
    if (occupancyChange) {
      const key = occupancyChange.dataset.occupancyChange;
      const step = Number(occupancyChange.dataset.step);
      if (key === "adults") searchAdults = Math.max(1, Math.min(20 - searchChildren, searchAdults + step));
      else if (key === "children") searchChildren = Math.max(0, Math.min(20 - searchAdults, searchChildren + step));
      else if (key === "rooms") searchRooms = Math.max(1, Math.min(8, searchRooms + step));
      searchGuests = searchAdults + searchChildren;
      syncSearchForms();
      replaceSearchParams();
      if (activeTab === "place") {
        const offering = state.offerings.find((item) => item.id === selectedOfferingId);
        const form = $("#place-availability-form");
        if (offering && form) updatePlaceAvailability(offering, searchCheckin, searchCheckout, searchGuests);
      }
      if (activeTab === "search") renderOfferings();
      return;
    }
    const occupancyDone = event.target.closest("[data-occupancy-done]");
    if (occupancyDone) {
      closeOccupancyPopover(document.getElementById(`occupancy-popover-${occupancyDone.dataset.occupancyDone}`), true);
      return;
    }
    if (event.target.closest("[data-confirm-accept]")) {
      closeConfirmation(true);
      return;
    }
    if (event.target.closest("[data-confirm-cancel]") || event.target === $("#confirmation-modal")) {
      closeConfirmation(false);
      return;
    }
    if (event.target.closest("#profile-enable-host-access")) return activateHostAccount();
    if (event.target.closest("#account-button")) {
      if (!currentUser) {
        openAuthModal("signin", "guest", null);
      } else {
        const dropdown = $("#account-dropdown");
        dropdown.classList.toggle("hidden");
        $("#account-button").setAttribute("aria-expanded", String(!dropdown.classList.contains("hidden")));
      }
      return;
    }
    const accountAction = event.target.closest("[data-account-action]");
    if (accountAction) {
      const action = accountAction.dataset.accountAction;
      $("#account-dropdown").classList.add("hidden");
      $("#account-button").setAttribute("aria-expanded", "false");
      if (action === "signout") {
        try { await confirmAndEndSession(); }
        catch (error) {
          console.error("Could not sign out of Gather.", error);
          showToast(`Could not sign out: ${error.message}`);
        }
      }
      else if (action === "profile") openProfileSettings();
      else if (action === "wishlist") {
        bookingFilter = "wishlist";
        bookingReferenceSearch = "";
        navigate("bookings");
        renderBookings();
      } else navigate(action);
      return;
    }
    const authMode = event.target.closest("[data-auth-mode]");
    if (authMode) {
      openAuthModal(authMode.dataset.authMode, authMode.dataset.authRole, authIntent);
      return;
    }
    const nav = event.target.closest("[data-tab-link]");
    if (nav) {
      event.preventDefault();
      navigate(nav.dataset.tabLink);
      if (nav.dataset.scrollTarget) {
        window.requestAnimationFrame(() => {
          const target = document.getElementById(nav.dataset.scrollTarget);
          if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
          if (nav.dataset.expandMap === "true" && $("#expand-map").getAttribute("aria-expanded") !== "true") {
            $("#expand-map").click();
          }
        });
      }
      if (nav.dataset.openChat === "true") {
        window.requestAnimationFrame(() => setTripChatOpen(true));
      }
      return;
    }
    const category = event.target.closest("[data-category]");
    if (category) {
      selectedCategory = category.dataset.category;
      renderCategories();
      renderOfferings();
      return;
    }
    const requestPlaceBooking = event.target.closest("[data-request-place-booking]");
    if (requestPlaceBooking) return openBookingModal(requestPlaceBooking.dataset.requestPlaceBooking);
    const offering = event.target.closest("[data-open-offering]");
    if (offering) {
      selectedOfferingId = offering.dataset.openOffering;
      if (!state.offerings.some((item) => item.id === selectedOfferingId) && offering.dataset.fallbackDestination) {
        searchTerm = offering.dataset.fallbackDestination;
        selectedCategory = "All stays";
        syncSearchForms();
        return navigate("search");
      }
      return navigate("place");
    }
    const favorite = event.target.closest("[data-favorite]");
    if (favorite) {
      if (!currentUser) {
        openAuthModal("signin", "guest", null);
        showToast("Sign in to save stays to your shared favorites.");
        return;
      }
      const active = !state.favorites.includes(favorite.dataset.favorite);
      const offeringId = favorite.dataset.favorite;
      const offeringRecord = state.offerings.find((item) => item.id === offeringId);
      if (!offeringRecord) return;
      const previousFavorites = [...state.favorites];
      state.favorites.splice(0, state.favorites.length, ...(
        active
          ? [...new Set([...state.favorites, offeringId])]
          : state.favorites.filter((id) => id !== offeringId)
      ));
      const updateFavoriteButtons = () => {
        $$("[data-favorite]").filter((button) => button.dataset.favorite === offeringId).forEach((button) => {
          const saved = state.favorites.includes(offeringId);
          button.classList.toggle("saved", saved);
          button.textContent = saved ? "♥" : "♡";
          button.setAttribute("aria-pressed", String(saved));
          button.setAttribute("aria-label", `${saved ? "Remove" : "Save"} ${offeringRecord.name} ${saved ? "from" : "to"} favorites`);
          button.disabled = true;
        });
      };
      const finishFavoriteButtons = () => {
        $$("[data-favorite]").filter((button) => button.dataset.favorite === offeringId).forEach((button) => {
          button.disabled = false;
        });
      };
      updateFavoriteButtons();
      renderCategories();
      if (activeTab === "search" && savedOnly) renderOfferings();
      renderBookings();
      try {
        if (offeringRecord && offeringRecord.propertyId) await GatherData.setWishlist(currentUser.id, offeringRecord.propertyId, active);
        else await GatherData.setFavorite(currentUser.id, offeringId, active);
        finishFavoriteButtons();
        showToast(active ? "Saved to your Gather favorites." : "Removed from your favorites.");
      } catch (error) {
        state.favorites.splice(0, state.favorites.length, ...previousFavorites);
        updateFavoriteButtons();
        finishFavoriteButtons();
        renderCategories();
        if (activeTab === "search" && savedOnly) renderOfferings();
        renderBookings();
        console.error("Could not update Gather favorites.", error);
        showToast(`Could not update favorite: ${error.message}`);
      }
      return;
    }
    const cancel = event.target.closest("[data-cancel-booking]");
    if (cancel) return cancelBooking(cancel.dataset.cancelBooking);
    const decision = event.target.closest("[data-booking-decision]");
    if (decision) return decideBooking(decision.dataset.bookingId, decision.dataset.bookingDecision);
    const adminStatus = event.target.closest("[data-admin-booking-status]");
    if (adminStatus && adminStatus.dataset.adminBookingStatus === "cancelled") return cancelAdminBooking(adminStatus.dataset.bookingId);
    const demoGcash = event.target.closest("[data-demo-gcash]");
    if (demoGcash) return simulateGcashPayment(demoGcash.dataset.demoGcash);
    const edit = event.target.closest("[data-edit-offering]");
    if (edit) {
      const offeringToEdit = state.offerings.find((item) => item.id === edit.dataset.editOffering);
      if (offeringToEdit && currentUser &&
        (currentUser.role === "admin" || offeringToEdit.ownerId === currentUser.id)) return openOfferingForm(offeringToEdit);
      return;
    }
    const editBooking = event.target.closest("[data-edit-booking]");
    if (editBooking) return openAdminBookingForm(editBooking.dataset.editBooking);
    const removeProperty = event.target.closest("[data-delete-property]");
    if (removeProperty) return removeHotelProperty(removeProperty.dataset.deleteProperty);
    const remove = event.target.closest("[data-delete-offering]");
    if (remove) return removeOffering(remove.dataset.deleteOffering);
    if (event.target.closest("#add-offering-button, #add-offering-inline")) return openOfferingForm();
    if (event.target.closest("[data-close-modal]") || event.target === elements.modal) closeModal();
    if (!event.target.closest(".account-dropdown")) {
      $("#account-dropdown").classList.add("hidden");
      $("#account-button").setAttribute("aria-expanded", "false");
    }
  });
  window.addEventListener("hashchange", () => {
    const route = window.location.hash.slice(1);
    if (route.startsWith("place/")) {
      let offeringId = "";
      try { offeringId = decodeURIComponent(route.slice("place/".length)); }
      catch (error) {
        console.warn("Could not read the place route.", error);
      }
      if (state.offerings.some((offering) => offering.id === offeringId)) {
        selectedOfferingId = offeringId;
        navigate("place", false);
      } else {
        navigate("search", false);
      }
      return;
    }
    if (route.startsWith("voucher/")) {
      try { voucherBookingId = decodeURIComponent(route.slice("voucher/".length)); }
      catch (error) {
        console.warn("Could not read the voucher route.", error);
        voucherBookingId = null;
      }
      navigate("voucher", false);
      return;
    }
    const target = route === "browse" ? "home" : route;
    if (target && ["home", "search", "bookings", "manage", "voucher"].includes(target) && target !== activeTab) {
      navigate(target, false);
    }
  });
  document.addEventListener("keydown", (event) => {
    const openDatePicker = $(".date-picker-popover:not([hidden])");
    if (event.key === "Escape" && openDatePicker) {
      closeDatePicker(openDatePicker, false, true);
      return;
    }
    const openOccupancyPopover = $(".occupancy-popover:not([hidden])");
    if (event.key === "Escape" && openOccupancyPopover) {
      closeOccupancyPopover(openOccupancyPopover, true);
      return;
    }
    if (event.key === "Escape" && !$("#property-lightbox").classList.contains("hidden")) {
      closeLightbox();
      return;
    }
    if (!$("#property-lightbox").classList.contains("hidden") && event.key === "ArrowRight") {
      showLightbox(lightboxIndex + 1);
      return;
    }
    if (!$("#property-lightbox").classList.contains("hidden") && event.key === "ArrowLeft") {
      showLightbox(lightboxIndex - 1);
      return;
    }
    if (pendingConfirmation) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeConfirmation(false);
        return;
      }
      if (event.key === "Tab") {
        const controls = $$(".confirmation-dialog button").filter((button) => !button.disabled);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
    }
    if (event.key === "Escape" && !elements.modal.classList.contains("hidden")) closeModal();
  });
  GatherData.onAuthStateChange((account) => {
    currentUser = account;
    window.dispatchEvent(new CustomEvent("gather-auth-changed"));
    renderAccountButton();
    watchBookingUpdates();
    refreshSharedData().catch((error) => {
      console.error("Could not refresh shared Gather data after an account change.", error);
      showToast(`Could not load shared Gather data: ${error.message}`);
    });
  });
  async function initialize() {
    try {
      currentUser = await GatherData.getCurrentProfile();
      renderAccountButton();
      watchBookingUpdates();
      await refreshSharedData();
    } catch (error) {
      sharedServiceError = error.message;
      console.error("Could not connect to the shared Gather database.", error);
      showToast(`Could not load Gather: ${error.message}`);
      state.offerings.length = 0;
      state.bookings.length = 0;
      state.favorites.length = 0;
      state.unavailableDates.length = 0;
      renderAccountButton();
      renderAll();
    }
    const hashRoute = window.location.hash.slice(1);
    if (hashRoute.startsWith("place/")) {
      try { selectedOfferingId = decodeURIComponent(hashRoute.slice("place/".length)); }
      catch (error) {
        console.warn("Could not read the place route.", error);
      }
    } else if (hashRoute.startsWith("voucher/")) {
      try { voucherBookingId = decodeURIComponent(hashRoute.slice("voucher/".length)); }
      catch (error) {
        console.warn("Could not read the voucher route.", error);
      }
    }
    const initialRoute = hashRoute === "browse" ? "home" : hashRoute.startsWith("place/") ? "place" : hashRoute.startsWith("voucher/") ? "voucher" : hashRoute;
    if (["home", "search", "bookings", "manage", "place", "voucher"].includes(initialRoute) && initialRoute !== "home") {
      navigate(initialRoute, false);
    } else {
      navigate("home", false);
    }
    if (window.sessionStorage.getItem("gather-booking-disclaimer-accepted") !== "true") showWelcomeGate();
  }
  initialize();
})();
