/* Force HTTPS. The backend's CORS only trusts the https:// origin, so a page
   opened over http:// can't fetch products (shows a blank "couldn't load").
   Upgrade immediately. (localhost is left alone for local development.) */
if (location.protocol === "http:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
  location.replace(location.href.replace(/^http:/, "https:"));
}

/* =========================================================
   CONFIG
   ========================================================= */
const SHOP_NAME = "French Worksheet Hub";

// Base URL of the Rails backend. Update this single line whenever
// the backend's address changes (e.g. after deploying to Railway).
const API_BASE = "https://worksheet-store-backend-production.up.railway.app";

// PayPal REST app Client ID (PUBLIC — safe to ship in the storefront).
// Sandbox client ID while testing; swap for the LIVE client ID to go live.
// Leave the REPLACE placeholder to disable PayPal buttons entirely.
const PAYPAL_CLIENT_ID = "AQUbJzZusqVW6a06RR71LwKAefAe8BcTDJZGC1owGbOl6kOgqv-6OZdRpSLPIqT2hyNbRewM1mvgPSvv";

let phoneIti = null;        // intl-tel-input instance, set up on load
let paypalLocalOrderId = null; // our backend Order id for the in-progress PayPal checkout
let productsBySlug = {};    // slug -> product, so the details modal can look one up
let currentCheckout = {};   // { slug, title, price, priceUsd } for the open checkout
let payMode = "inr";        // "inr" -> Razorpay ₹  |  "usd" -> PayPal $
let inappDismissed = false; // buyer closed the "open in browser" notice this session

/* ---------- small HTML-escaping helper ---------- */
function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/* ---------- Google Analytics ecommerce events ----------
   Fire GA4 funnel events so Analytics can show conversion + revenue, not just
   page views. No-op if the gtag tag isn't loaded. */
function track(name, params) {
  if (window.gtag) {
    try { window.gtag("event", name, params || {}); } catch (e) { /* ignore */ }
  }
}

/* Build the { currency, value, items } payload for GA4, in whichever currency
   the buyer is actually paying. Accepts either a single product object or a
   checkout aggregate carrying an `items` array (cart checkout). */
function ecommercePayload(p, usd) {
  if (p && p.items && p.items.length) {
    var line = p.items.map(function (it) {
      var v = usd ? Number(it.priceUsd) : Number(it.price);
      return { item_id: it.slug, item_name: it.title, price: isNaN(v) ? 0 : v, quantity: 1 };
    });
    var total = line.reduce(function (s, it) { return s + it.price; }, 0);
    return { currency: usd ? "USD" : "INR", value: total, items: line };
  }

  var value = usd ? Number(p.priceUsd || p.price_usd) : Number(p.price);
  return {
    currency: usd ? "USD" : "INR",
    value: isNaN(value) ? 0 : value,
    items: [{
      item_id: p.slug,
      item_name: p.title,
      price: isNaN(value) ? 0 : value,
      quantity: 1
    }]
  };
}

/* ---------- in-app browser handling ----------
   Instagram/Facebook/etc. open links in an embedded webview, not the real
   browser. Payment popups (esp. PayPal) frequently break there, so we detect it
   and nudge the buyer to open the page in Safari/Chrome. */
function isInAppBrowser() {
  var ua = navigator.userAgent || navigator.vendor || "";
  var signatures = [
    "Instagram", "FBAN", "FBAV", "FB_IAB", "FBIOS",   // Instagram / Facebook
    "Line/", "Twitter", "Snapchat", "Pinterest",       // other social apps
    "musical_ly", "Bytedance", "TikTok", "LinkedInApp",
    "; wv)"                                             // generic Android WebView
  ];
  for (var i = 0; i < signatures.length; i++) {
    if (ua.indexOf(signatures[i]) !== -1) return true;
  }
  return false;
}

/* Copy the current page URL so the buyer can paste it into a real browser. */
function copyCheckoutLink() {
  var url = window.location.href;
  var btn = document.getElementById("inapp-copy");
  var done = function () { if (btn) btn.textContent = "Link copied ✓ — paste in Safari / Chrome"; };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done).catch(function () { fallbackCopy(url); done(); });
  } else {
    fallbackCopy(url); done();
  }
}

function fallbackCopy(text) {
  var ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus(); ta.select();
  try { document.execCommand("copy"); } catch (e) { /* nothing else we can do */ }
  document.body.removeChild(ta);
}

/* =========================================================
   CART  (localStorage; a set of DISTINCT worksheets, no quantities —
   a PDF is something you own or don't. Prices are display-only; the
   backend re-snapshots the authoritative price at order creation.)
   ========================================================= */
var CART_KEY = "fwh_cart_v1";

function getCart() {
  try {
    var c = JSON.parse(localStorage.getItem(CART_KEY));
    return Array.isArray(c) ? c : [];
  } catch (e) { return []; }
}

function saveCart(items) {
  localStorage.setItem(CART_KEY, JSON.stringify(items));
  updateCartBadge();
}

function cartHas(slug) {
  return getCart().some(function (i) { return i.slug === slug; });
}

function addToCart(item) {
  var c = getCart();
  if (!c.some(function (i) { return i.slug === item.slug; })) c.push(item);
  saveCart(c);
}

function removeFromCart(slug) {
  saveCart(getCart().filter(function (i) { return i.slug !== slug; }));
}

function clearPurchased(slugs) {
  saveCart(getCart().filter(function (i) { return slugs.indexOf(i.slug) === -1; }));
}

function updateCartBadge() {
  var badge = document.getElementById("cart-badge");
  if (!badge) return;
  var n = getCart().length;
  badge.textContent = n;
  badge.hidden = n === 0;
}

var CART_DRAWER_HTML =
  '<div class="cart-overlay" id="cart-overlay" aria-hidden="true">' +
    '<aside class="cart-panel" role="dialog" aria-modal="true" aria-label="Your cart">' +
      '<div class="cart-head">' +
        '<h3>Your cart</h3>' +
        '<button class="checkout-close" id="cart-close" type="button" aria-label="Close cart">&times;</button>' +
      '</div>' +
      '<div class="cart-items" id="cart-items"></div>' +
      '<div class="cart-foot" id="cart-foot">' +
        '<div class="cart-subtotal"><span>Subtotal</span><strong id="cart-subtotal">₹0</strong></div>' +
        '<button class="btn btn-buy" id="cart-checkout" type="button">Checkout</button>' +
        '<button class="cart-continue" id="cart-continue" type="button">Continue shopping</button>' +
      '</div>' +
    '</aside>' +
  '</div>';

/* Build the header cart button + drawer, wire events. Runs on any page that
   loads script.js (the shopping pages). */
function setupCart() {
  var header = document.querySelector(".header-inner");
  if (!header) return;

  if (!document.getElementById("cart-btn")) {
    var btn = document.createElement("button");
    btn.className = "cart-btn";
    btn.id = "cart-btn";
    btn.type = "button";
    btn.setAttribute("aria-label", "Open cart");
    btn.innerHTML = '<span class="cart-ico" aria-hidden="true">🛒</span><span class="cart-badge" id="cart-badge" hidden>0</span>';
    var toggle = header.querySelector(".nav-toggle");
    header.insertBefore(btn, toggle || null);
  }

  if (!document.getElementById("cart-overlay")) {
    var holder = document.createElement("div");
    holder.innerHTML = CART_DRAWER_HTML;
    document.body.appendChild(holder.firstChild);
  }

  document.getElementById("cart-btn").addEventListener("click", openCart);
  document.getElementById("cart-close").addEventListener("click", closeCart);
  document.getElementById("cart-continue").addEventListener("click", closeCart);
  document.getElementById("cart-checkout").addEventListener("click", cartCheckout);
  var overlay = document.getElementById("cart-overlay");
  overlay.addEventListener("click", function (e) { if (e.target === overlay) closeCart(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && overlay.classList.contains("open")) closeCart();
  });

  updateCartBadge();

  // Deep link from another page's cart button: shop.html?cart=1 opens the cart.
  if (/[?&]cart=1/.test(window.location.search)) openCart();
}

function openCart() {
  renderCart();
  var overlay = document.getElementById("cart-overlay");
  if (!overlay) return;
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function closeCart() {
  var overlay = document.getElementById("cart-overlay");
  if (!overlay) return;
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

function renderCart() {
  var wrap = document.getElementById("cart-items");
  var foot = document.getElementById("cart-foot");
  if (!wrap) return;

  var cart = getCart();
  if (!cart.length) {
    wrap.innerHTML = '<p class="cart-empty">Your cart is empty.</p>';
    if (foot) foot.hidden = true;
    return;
  }

  if (foot) foot.hidden = false;
  wrap.innerHTML = cart.map(function (i) {
    return '<div class="cart-item">' +
      '<div class="cart-item-info">' +
        '<div class="cart-item-title">' + escapeHtml(i.title) + "</div>" +
        '<div class="cart-item-price">₹' + escapeHtml(i.price) + "</div>" +
      "</div>" +
      '<button class="cart-remove" type="button" data-remove-slug="' + escapeHtml(i.slug) + '">Remove</button>' +
      "</div>";
  }).join("");

  var total = cart.reduce(function (s, i) { return s + Number(i.price || 0); }, 0);
  document.getElementById("cart-subtotal").textContent = "₹" + total;
}

/* Checkout the whole cart. On a page without the checkout modal, bounce to the
   shop with the cart open. */
function cartCheckout() {
  var cart = getCart();
  if (!cart.length) return;

  if (!document.getElementById("checkout-overlay")) {
    window.location.href = "shop.html?cart=1";
    return;
  }
  closeCart();
  startCheckout(cart);
}

/* =========================================================
   SETUP (runs once the page is ready)
   ========================================================= */
document.addEventListener("DOMContentLoaded", function () {
  // Mobile nav toggle
  var toggle = document.getElementById("nav-toggle");
  var nav = document.getElementById("site-nav");
  if (toggle && nav) {
    toggle.setAttribute("aria-expanded", "false");
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.textContent = open ? "✕" : "☰";
    });
    // Close the menu after tapping a link, or tapping outside it
    nav.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        nav.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.textContent = "☰";
      });
    });
    document.addEventListener("click", function (e) {
      if (nav.classList.contains("open") && !nav.contains(e.target) && e.target !== toggle) {
        nav.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.textContent = "☰";
      }
    });
  }

  // Subtle shadow under the sticky header once the page is scrolled
  var header = document.querySelector(".site-header");
  if (header) {
    var onScroll = function () { header.classList.toggle("scrolled", window.scrollY > 8); };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  setupCheckout();
  setupCart();
});

/* Initialise the checkout modal: phone input, country list, and events. */
function setupCheckout() {
  var overlay = document.getElementById("checkout-overlay");
  if (!overlay) return; // page has no checkout modal

  var phoneInput = document.getElementById("co-phone");
  if (phoneInput && window.intlTelInput) {
    phoneIti = window.intlTelInput(phoneInput, {
      initialCountry: "in",
      preferredCountries: ["in", "us", "gb", "ca", "fr", "ae", "au"],
      separateDialCode: true,
      dropdownContainer: document.body,
      utilsScript: "https://cdn.jsdelivr.net/npm/intl-tel-input@18.2.1/build/js/utils.js"
    });
  }

  // Populate the address Country dropdown from intl-tel-input's data
  var countrySelect = document.getElementById("co-country");
  if (countrySelect && window.intlTelInputGlobals) {
    var countries = window.intlTelInputGlobals.getCountryData();
    var options = ['<option value="">Select country</option>'];
    countries.forEach(function (c) {
      options.push('<option value="' + escapeHtml(c.name) + '">' + escapeHtml(c.name) + "</option>");
    });
    countrySelect.innerHTML = options.join("");
    countrySelect.value = "India";
    // When the buyer changes their country, re-pick the payment method.
    countrySelect.addEventListener("change", function () {
      setPayModeFromCountry();
      applyPaymentMethod();
    });
  }

  // The ₹ / $ toggle lets VPN users / travellers override the auto-detection.
  var inrBtn = document.getElementById("pay-inr");
  var usdBtn = document.getElementById("pay-usd");
  if (inrBtn) inrBtn.addEventListener("click", function () { payMode = "inr"; applyPaymentMethod(); });
  if (usdBtn) usdBtn.addEventListener("click", function () { payMode = "usd"; applyPaymentMethod(); });

  // "Open in browser" notice for in-app webviews (Instagram etc.).
  var copyBtn = document.getElementById("inapp-copy");
  if (copyBtn) copyBtn.addEventListener("click", copyCheckoutLink);
  var dismissBtn = document.getElementById("inapp-dismiss");
  if (dismissBtn) dismissBtn.addEventListener("click", function () {
    inappDismissed = true;
    var notice = document.getElementById("inapp-notice");
    if (notice) notice.hidden = true;
  });

  // Guess the buyer's country from their IP so international visitors are shown
  // PayPal (and Indian visitors Razorpay) automatically — no self-selection.
  detectBuyerCountry();

  // Close interactions
  document.getElementById("checkout-close").addEventListener("click", closeCheckout);
  overlay.addEventListener("click", function (e) { if (e.target === overlay) closeCheckout(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeCheckout(); });
  document.getElementById("success-close").addEventListener("click", closeCheckout);

  // Form submit
  document.getElementById("checkout-form").addEventListener("submit", submitCheckout);

  // International rail (PayPal). No-op if no client id is configured.
  setupPaypal();
}

/* Look up the visitor's country from their IP and pre-select it, so the right
   payment method shows up front. Fails silently — if the lookup doesn't work,
   we default to India/Razorpay and the buyer can still change their country. */
function detectBuyerCountry() {
  fetch("https://get.geojs.io/v1/ip/country.json")
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (data) {
      var iso2 = data && data.country ? String(data.country).toLowerCase() : "";
      if (!iso2 || iso2 === "in") return; // default is already India

      // Move the phone field's country too, so the dial code matches.
      if (phoneIti && phoneIti.setCountry) phoneIti.setCountry(iso2);

      // Pre-select the matching name in the address Country dropdown.
      var countrySelect = document.getElementById("co-country");
      if (countrySelect && window.intlTelInputGlobals) {
        var match = window.intlTelInputGlobals.getCountryData().filter(function (c) {
          return c.iso2 === iso2;
        })[0];
        if (match) countrySelect.value = match.name;
      }
      setPayModeFromCountry();
      applyPaymentMethod();
    })
    .catch(function () { /* offline or blocked — keep the India default */ });
}

/* Default the ₹/$ mode from the currently selected country. */
function setPayModeFromCountry() {
  var countrySelect = document.getElementById("co-country");
  var country = countrySelect ? countrySelect.value : "India";
  payMode = (country === "India" || country === "") ? "inr" : "usd";
}

/* Show exactly one payment method, driven by payMode:
   "inr" -> Razorpay in ₹   |   "usd" -> PayPal in $.
   The ₹/$ toggle only appears when the worksheet has an international ($) price
   — otherwise only ₹ is possible, so there's no choice to offer. */
function applyPaymentMethod() {
  // Nothing to show until a worksheet's checkout has been opened.
  if (currentCheckout.price == null && currentCheckout.priceUsd == null) return;

  var hasUsd = currentCheckout.priceUsd !== "" && currentCheckout.priceUsd != null;
  if (!hasUsd) payMode = "inr"; // no $ price set -> ₹ is the only option

  var razorpayBtn = document.getElementById("checkout-submit");
  var trust = document.querySelector(".checkout-trust");
  var paypalSection = document.getElementById("paypal-section");
  var amountEl = document.getElementById("checkout-amount");

  // Region toggle: only meaningful when both currencies are available.
  var region = document.getElementById("pay-region");
  if (region) region.hidden = !hasUsd;
  var inrBtn = document.getElementById("pay-inr");
  var usdBtn = document.getElementById("pay-usd");
  if (inrBtn && usdBtn) {
    inrBtn.classList.toggle("active", payMode === "inr");
    usdBtn.classList.toggle("active", payMode === "usd");
    inrBtn.setAttribute("aria-pressed", payMode === "inr" ? "true" : "false");
    usdBtn.setAttribute("aria-pressed", payMode === "usd" ? "true" : "false");
  }

  if (payMode === "usd" && hasUsd) {
    // Pay in dollars: PayPal only.
    if (razorpayBtn) razorpayBtn.hidden = true;
    if (trust) trust.hidden = true;
    if (paypalSection) {
      document.getElementById("paypal-amount").textContent = "$" + currentCheckout.priceUsd;
      paypalSection.hidden = false;
    }
    if (amountEl) amountEl.textContent = "$" + currentCheckout.priceUsd;
  } else {
    // Pay in rupees: Razorpay only.
    if (razorpayBtn) razorpayBtn.hidden = false;
    if (trust) trust.hidden = false;
    if (paypalSection) paypalSection.hidden = true;
    if (amountEl) amountEl.textContent = "₹" + currentCheckout.price;
    document.getElementById("checkout-amount-btn").textContent = "₹" + currentCheckout.price;
  }
}

/* Load the PayPal JS SDK and render its buttons into the checkout modal. */
function setupPaypal() {
  if (!PAYPAL_CLIENT_ID || PAYPAL_CLIENT_ID.indexOf("REPLACE") === 0) return;
  if (!document.getElementById("paypal-button-container")) return;

  var s = document.createElement("script");
  s.src = "https://www.paypal.com/sdk/js?client-id=" +
          encodeURIComponent(PAYPAL_CLIENT_ID) +
          "&currency=USD&intent=capture&disable-funding=credit";
  s.onload = renderPaypalButtons;
  s.onerror = function () { console.error("PayPal SDK failed to load."); };
  document.head.appendChild(s);
}

function renderPaypalButtons() {
  if (!window.paypal || !document.getElementById("paypal-button-container")) return;

  window.paypal.Buttons({
    style: { layout: "vertical", color: "gold", shape: "pill", label: "paypal", tagline: false },

    // Validate BEFORE PayPal opens its window, so an empty form shows the exact
    // field error ("Please enter your full name") instead of a generic failure,
    // and the popup doesn't flash open and close.
    onClick: function (data, actions) {
      var payload = collectCheckoutPayload(); // shows the specific error if invalid
      return payload ? actions.resolve() : actions.reject();
    },

    // Create our Order + a PayPal order, hand its id back.
    createOrder: function () {
      var payload = collectCheckoutPayload();
      if (!payload) return Promise.reject(new Error("checkout form invalid"));
      payload.provider = "paypal";

      return fetch(API_BASE + "/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
        body: JSON.stringify(payload)
      })
        .then(function (res) { return res.json().then(function (b) { return { ok: res.ok, body: b }; }); })
        .then(function (r) {
          if (!r.ok || r.body.error || !r.body.paypal_order_id) {
            showError(r.body.error || "Couldn't start PayPal checkout. Please try again.");
            throw new Error("paypal create failed");
          }
          paypalLocalOrderId = r.body.order_id;
          return r.body.paypal_order_id;
        });
    },

    // Buyer approved — capture server-side, then show success.
    onApprove: function () {
      return fetch(API_BASE + "/orders/" + paypalLocalOrderId + "/paypal_capture", {
        method: "POST",
        headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" }
      })
        .then(function (res) { return res.json().then(function (b) { return { ok: res.ok, body: b }; }); })
        .then(function (r) {
          if (!r.ok || r.body.error) {
            showError(r.body.error || "We couldn't confirm your payment. If you were charged, contact us.");
            throw new Error("paypal capture failed");
          }
          showCheckoutSuccess(document.getElementById("co-email").value.trim());
        });
    },

    onError: function (err) {
      console.error("PayPal error:", err);
      // Don't clobber a specific message (e.g. a validation or backend error)
      // that's already on screen with the generic one.
      var errorBox = document.getElementById("checkout-error");
      if (errorBox && errorBox.hidden) {
        showError("PayPal couldn't complete the payment. Please try again, or use the option above.");
      }
    }
  }).render("#paypal-button-container");
}

/* Read + validate the checkout form. Returns a payload object, or null (after
   showing an error) if anything is invalid. Shared by Razorpay + PayPal. */
function collectCheckoutPayload() {
  document.getElementById("checkout-error").hidden = true;

  var phoneInput = document.getElementById("co-phone");
  var dialCode = "";
  if (phoneIti && phoneIti.getSelectedCountryData().dialCode) {
    dialCode = "+" + phoneIti.getSelectedCountryData().dialCode + " ";
  }

  var payload = {
    items:        (currentCheckout.items || []).map(function (i) { return { slug: i.slug }; }),
    name:         document.getElementById("co-name").value.trim(),
    email:        document.getElementById("co-email").value.trim(),
    phone:        (dialCode + phoneInput.value.trim()).trim(),
    address_line: document.getElementById("co-address").value.trim(),
    city:         document.getElementById("co-city").value.trim(),
    state:        document.getElementById("co-state").value.trim(),
    postal_code:  document.getElementById("co-postal").value.trim(),
    country:      document.getElementById("co-country").value
  };

  if (!payload.name) { showError("Please enter your full name."); return null; }
  if (payload.name.length > 100) { showError("Please enter a shorter name."); return null; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email) || payload.email.length > 150) {
    showError("Please enter a valid email address."); return null;
  }

  // Country-aware phone check: when intl-tel-input's utils have loaded, validate
  // the number against the selected country's rules (correct digit count, etc.).
  // Fall back to a basic length check if utils aren't ready yet.
  if (window.intlTelInputUtils && phoneIti && typeof phoneIti.isValidNumber === "function") {
    if (!phoneIti.isValidNumber()) {
      showError("Please enter a valid phone number for the country you selected."); return null;
    }
  } else if (phoneInput.value.replace(/\D/g, "").length < 5) {
    showError("Please enter a valid phone number."); return null;
  }

  return payload;
}

/* =========================================================
   OPEN / CLOSE
   ========================================================= */
/* Single-worksheet "Buy now" — a one-item checkout. */
function openCheckout(slug, title, price, priceUsd) {
  startCheckout([{ slug: slug, title: title, price: price, priceUsd: priceUsd }]);
}

/* Open the checkout modal for one OR many worksheets. `items` is an array of
   { slug, title, price, priceUsd }. Amounts are summed; PayPal ($) is offered
   only when every item has an international price. */
function startCheckout(items) {
  var overlay = document.getElementById("checkout-overlay");
  if (!overlay || !items || !items.length) return;

  paypalLocalOrderId = null;

  var totalInr = items.reduce(function (s, i) { return s + Number(i.price || 0); }, 0);
  var allUsd = items.every(function (i) { return i.priceUsd !== "" && i.priceUsd != null; });
  var totalUsd = allUsd ? items.reduce(function (s, i) { return s + Number(i.priceUsd || 0); }, 0) : null;

  currentCheckout = {
    items: items,
    slug: items.length === 1 ? items[0].slug : "cart",
    title: items.length === 1 ? items[0].title : items.length + " worksheets",
    price: totalInr,
    priceUsd: totalUsd
  };

  document.getElementById("checkout-product").textContent = currentCheckout.title;
  document.getElementById("checkout-amount-btn").textContent = "₹" + totalInr;

  // Default the ₹/$ choice from the detected country, then show that method.
  setPayModeFromCountry();
  applyPaymentMethod();

  track("begin_checkout", ecommercePayload(currentCheckout, payMode === "usd"));

  // Nudge in-app-browser buyers (Instagram etc.) to open in a real browser.
  var notice = document.getElementById("inapp-notice");
  if (notice) notice.hidden = !(isInAppBrowser() && !inappDismissed);

  // reset to the form view (in case a previous success is showing)
  document.getElementById("checkout-form").hidden = false;
  document.querySelector(".checkout-head").hidden = false;
  document.getElementById("checkout-success").hidden = true;
  document.getElementById("checkout-error").hidden = true;

  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  var nameField = document.getElementById("co-name");
  if (nameField) nameField.focus();
}

function closeCheckout() {
  var overlay = document.getElementById("checkout-overlay");
  if (!overlay) return;
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

function showError(message) {
  var box = document.getElementById("checkout-error");
  box.textContent = message;
  box.hidden = false;
}

/* =========================================================
   SUBMIT -> create order -> open Razorpay
   ========================================================= */
function submitCheckout(e) {
  e.preventDefault();

  // For international buyers the Razorpay button is hidden and PayPal is the
  // only method — don't let an Enter keypress start a ₹ Razorpay order.
  var submitBtnEl = document.getElementById("checkout-submit");
  if (submitBtnEl && submitBtnEl.hidden) return;

  var payload = collectCheckoutPayload();
  if (!payload) return;
  payload.provider = "razorpay";

  var submitBtn = document.getElementById("checkout-submit");
  var originalBtnHtml = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.textContent = "Starting secure checkout…";

  fetch(API_BASE + "/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
    body: JSON.stringify(payload)
  })
    .then(function (res) { return res.json().then(function (b) { return { ok: res.ok, body: b }; }); })
    .then(function (r) {
      if (!r.ok || r.body.error) {
        showError(r.body.error || "Something went wrong. Please try again.");
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalBtnHtml;
        return;
      }

      var data = r.body;
      var options = {
        key: data.razorpay_key_id,
        amount: data.amount,
        currency: "INR",
        name: SHOP_NAME,
        description: data.product_title,
        order_id: data.razorpay_order_id,
        prefill: { name: payload.name, email: payload.email, contact: payload.phone },
        notes: { city: payload.city, country: payload.country },
        theme: { color: "#c1432e" },
        handler: function () { showCheckoutSuccess(payload.email); },
        modal: {
          ondismiss: function () {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalBtnHtml;
          }
        }
      };

      var rzp = new Razorpay(options);
      rzp.open();
    })
    .catch(function (err) {
      console.error("Checkout error:", err);
      showError("Couldn't reach the server. Please check your connection and try again.");
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalBtnHtml;
    });
}

function showCheckoutSuccess(email) {
  document.getElementById("success-email").textContent = email;
  document.querySelector(".checkout-head").hidden = true;
  document.getElementById("checkout-form").hidden = true;
  var paypalSection = document.getElementById("paypal-section");
  if (paypalSection) paypalSection.hidden = true;
  document.getElementById("checkout-success").hidden = false;

  // Report the sale to GA4 so revenue + conversion show up in reports.
  var payload = ecommercePayload(currentCheckout, payMode === "usd");
  payload.transaction_id = (currentCheckout.slug || "order") + "-" + Date.now();
  track("purchase", payload);

  // Empty the purchased worksheets from the cart (no-op for a "Buy now").
  if (currentCheckout.items && currentCheckout.items.length) {
    clearPurchased(currentCheckout.items.map(function (i) { return i.slug; }));
  }
}

/* =========================================================
   PRODUCT DESCRIPTION HELPERS
   A worksheet description is plain text typed in the admin. It may be a
   single line, or a rich multi-line overview with headings and "•" bullets.
   These turn it into (a) a short card teaser and (b) formatted modal HTML.
   ========================================================= */
function descLines(text) {
  return String(text == null ? "" : text).split(/\r?\n/);
}
function isBullet(line) {
  return /^\s*[•\-\*]\s+/.test(line);
}

/* Convert inline Markdown emphasis on ALREADY-ESCAPED text, so descriptions
   pasted in any common Markdown style render cleanly instead of showing raw
   markers. Only **bold** / __bold__ (single * is reserved for bullets). Safe
   because it only wraps already-escaped content in <strong>. */
function inlineFmt(escaped) {
  return escaped
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<strong>$1</strong>");
}

/* Short teaser for the card: the first real line, capped so tall cards don't
   push the price/buy button down the page. The full text lives in the modal. */
function descTeaser(text) {
  var first = "";
  var lines = descLines(text);
  for (var i = 0; i < lines.length; i++) {
    var t = lines[i].trim();
    if (t && !isBullet(t)) { first = t; break; }
  }
  if (!first) first = String(text || "").trim();
  first = first.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1");
  if (first.length <= 150) return first;
  var cut = first.slice(0, 150);
  var sp = cut.lastIndexOf(" ");
  return (sp > 100 ? cut.slice(0, sp) : cut).replace(/[.,;:\s]+$/, "") + "…";
}

/* Only worth a "See what's inside" modal if there's structure or real length. */
function productHasDetails(text) {
  var t = String(text || "");
  return /\r?\n/.test(t.trim()) || t.trim().length > 140;
}

/* Build safe, formatted HTML from the plain-text description:
   - "• item" / "- item" lines become a checklist
   - a line directly followed by bullets becomes a section heading
   - "Label: value" lines become a meta row
   - everything else becomes a paragraph */
function formatDescription(text) {
  var lines = descLines(text);
  var html = "";
  var listOpen = false;
  function closeList() { if (listOpen) { html += "</ul>"; listOpen = false; } }

  for (var i = 0; i < lines.length; i++) {
    var raw = lines[i].trim();
    if (!raw) { closeList(); continue; }

    if (isBullet(raw)) {
      if (!listOpen) { html += '<ul class="details-list">'; listOpen = true; }
      html += "<li>" + inlineFmt(escapeHtml(raw.replace(/^\s*[•\-\*]\s+/, ""))) + "</li>";
      continue;
    }

    closeList();
    var next = (lines[i + 1] || "").trim();
    var kv = raw.match(/^([A-Za-z][\w '/&]{1,24}):\s*(.+)$/);
    var boldOnly = /^\*\*(.+)\*\*$/.exec(raw);   // a whole line wrapped in ** ** = heading
    if (boldOnly || isBullet(next)) {
      html += '<h4 class="details-h">' + inlineFmt(escapeHtml(boldOnly ? boldOnly[1] : raw)) + "</h4>";
    } else if (kv) {
      html += '<p class="details-meta"><strong>' + escapeHtml(kv[1]) +
              ":</strong> " + inlineFmt(escapeHtml(kv[2])) + "</p>";
    } else {
      html += "<p>" + inlineFmt(escapeHtml(raw)) + "</p>";
    }
  }
  closeList();
  return html;
}

/* =========================================================
   PRODUCT DETAILS MODAL
   ========================================================= */
function openDetails(slug) {
  var overlay = document.getElementById("details-overlay");
  var p = productsBySlug[slug];
  if (!overlay || !p) return;

  track("view_item", ecommercePayload(p, false));

  var level = (p.level == null ? "" : String(p.level)).trim();
  var levelEl = document.getElementById("details-level");
  levelEl.textContent = level;
  levelEl.hidden = !level;

  document.getElementById("details-title").textContent = p.title;
  document.getElementById("details-price").textContent = "₹" + p.price;

  // "What's inside": page count + a curated page-1 preview (if the admin added
  // one), teased with a lock, then the formatted description.
  var pages = (p.page_count == null || p.page_count === "") ? "" : String(p.page_count);
  var previewHtml = "";
  if (p.preview_url) {
    previewHtml =
      '<figure class="details-preview">' +
        '<img src="' + escapeHtml(p.preview_url) + '" alt="Preview of page 1" loading="lazy">' +
        '<figcaption class="details-preview-lock">🔒 ' +
          (pages ? "Buy to unlock all " + escapeHtml(pages) + " pages" : "Full worksheet after purchase") +
        "</figcaption>" +
      "</figure>";
  }
  var pagesHtml = pages
    ? '<p class="details-pages">📄 ' + escapeHtml(pages) + " pages · </p>"
    : "";
  document.getElementById("details-body").innerHTML =
    previewHtml + pagesHtml + formatDescription(p.description);

  var usd = p.price_usd == null ? "" : p.price_usd;

  var buyBtn = document.getElementById("details-buy");
  buyBtn.onclick = function () {
    closeDetails();
    openCheckout(p.slug, p.title, p.price, usd);
  };

  var addBtn = document.getElementById("details-add");
  if (addBtn) {
    addBtn.onclick = function () {
      addToCart({ slug: p.slug, title: p.title, price: p.price, priceUsd: usd });
      flashAdded(addBtn);
    };
  }

  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  overlay.querySelector(".details-box").scrollTop = 0;
}

function closeDetails() {
  var overlay = document.getElementById("details-overlay");
  if (!overlay) return;
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
  // don't unlock scroll if the checkout modal is what's now open
  if (!document.querySelector(".checkout-overlay.open")) {
    document.body.style.overflow = "";
  }
}

/* =========================================================
   PRODUCT GRID
   ========================================================= */
function renderProducts(containerId) {
  var container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = '<p style="color:var(--ink-soft);">Loading worksheets…</p>';

  fetchProductsWithRetry(1)
    .then(function (products) {
      if (!products.length) {
        container.innerHTML = '<p style="color:var(--ink-soft);">No worksheets available right now — check back soon!</p>';
        return;
      }

      productsBySlug = {};
      container.innerHTML = products.map(function (p) {
        productsBySlug[p.slug] = p;
        var level = (p.level == null ? "" : String(p.level)).trim();
        var desc = p.description == null ? "" : String(p.description);
        var pages = (p.page_count == null || p.page_count === "") ? "" : String(p.page_count);
        return (
          '<div class="product-card">' +
            // decorative "exercise-book" preview (no real content — pure brand styling)
            '<div class="product-thumb" aria-hidden="true">' +
              '<div class="thumb-head">' +
                '<span class="thumb-label">Exercice</span>' +
                '<span class="thumb-stamp">FR</span>' +
              "</div>" +
              '<div class="thumb-row"></div>' +
              '<div class="thumb-row short"></div>' +
              '<div class="thumb-row"></div>' +
            "</div>" +
            (level ? '<span class="tag">' + escapeHtml(level) + "</span>" : "") +
            "<h3>" + escapeHtml(p.title) + "</h3>" +
            (pages ? '<p class="product-pages">📄 ' + escapeHtml(pages) + " pages</p>" : "") +
            "<p>" + escapeHtml(descTeaser(desc)) + "</p>" +
            (productHasDetails(desc)
              ? '<button class="product-more" type="button" data-details-slug="' +
                  escapeHtml(p.slug) + '">See what’s inside →</button>'
              : "") +
            '<div class="product-price">' +
              '<div><span class="price-now">₹' + escapeHtml(p.price) + "</span></div>" +
              '<div class="product-actions">' +
                '<button class="btn btn-add add-cart" type="button"' +
                  ' data-slug="' + escapeHtml(p.slug) + '"' +
                  ' data-title="' + escapeHtml(p.title) + '"' +
                  ' data-price="' + escapeHtml(p.price) + '"' +
                  ' data-price-usd="' + escapeHtml(p.price_usd == null ? "" : p.price_usd) + '">Add to cart</button>' +
                '<button class="btn btn-buy" type="button"' +
                  ' data-slug="' + escapeHtml(p.slug) + '"' +
                  ' data-title="' + escapeHtml(p.title) + '"' +
                  ' data-price="' + escapeHtml(p.price) + '"' +
                  ' data-price-usd="' + escapeHtml(p.price_usd == null ? "" : p.price_usd) + '">Buy now</button>' +
              "</div>" +
            "</div>" +
          "</div>"
        );
      }).join("");
    })
    .catch(function () {
      container.innerHTML =
        '<div style="color:var(--ink-soft); line-height:1.6;">' +
          '<p>Couldn\'t load the worksheets just now — this is usually a momentary hiccup.</p>' +
          '<p style="margin-top:12px;">' +
            '<button type="button" onclick="renderProducts(\'' + containerId + '\')" ' +
              'style="background:var(--red);color:#fff;border:none;border-radius:999px;padding:10px 24px;font:inherit;font-weight:600;cursor:pointer;">Try again</button>' +
          '</p>' +
          '<p style="margin-top:12px; font-size:0.9rem;">Still stuck? Make sure the address starts with <strong>https://</strong>, ' +
            'or email <a href="mailto:frenchworksheethub@gmail.com" style="color:var(--red);">frenchworksheethub@gmail.com</a> ' +
            'and we\'ll send your worksheet directly.</p>' +
        '</div>';
    });
}

/* Fetch the product list, retrying a few times with a short backoff. Most
   "couldn't load" cases are a backend cold-start or a brief network blip on the
   visitor's side — a silent retry rides those out instead of failing hard. */
function fetchProductsWithRetry(attempt) {
  return fetch(API_BASE + "/products")
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .catch(function (err) {
      if (attempt < 3) {
        return new Promise(function (resolve) {
          setTimeout(function () { resolve(fetchProductsWithRetry(attempt + 1)); }, attempt * 1200);
        });
      }
      throw err;
    });
}

/* Open the checkout when any "Buy now" button is clicked, or the details
   modal when "See what's inside" is clicked. Delegated so it works for cards
   added dynamically, on both the homepage and the shop page. */
document.addEventListener("click", function (e) {
  var add = e.target.closest(".add-cart");
  if (add && add.dataset.slug) {
    addToCart({
      slug: add.dataset.slug, title: add.dataset.title,
      price: add.dataset.price, priceUsd: add.dataset.priceUsd
    });
    flashAdded(add);
    return;
  }

  var buy = e.target.closest(".btn-buy");
  if (buy && buy.dataset.slug) {
    openCheckout(buy.dataset.slug, buy.dataset.title, buy.dataset.price, buy.dataset.priceUsd);
    return;
  }

  var remove = e.target.closest(".cart-remove");
  if (remove && remove.dataset.removeSlug) {
    removeFromCart(remove.dataset.removeSlug);
    renderCart();
    return;
  }

  var more = e.target.closest(".product-more");
  if (more && more.dataset.detailsSlug) {
    openDetails(more.dataset.detailsSlug);
  }
});

/* Brief "Added ✓" confirmation on the button, then restore. */
function flashAdded(btn) {
  if (btn.dataset.flashing) return;
  btn.dataset.flashing = "1";
  var original = btn.textContent;
  btn.textContent = "Added ✓";
  btn.classList.add("is-added");
  setTimeout(function () {
    btn.textContent = original;
    btn.classList.remove("is-added");
    delete btn.dataset.flashing;
  }, 1200);
}

/* Details modal close interactions (only present on pages with products). */
(function () {
  var overlay = document.getElementById("details-overlay");
  if (!overlay) return;
  document.getElementById("details-close").addEventListener("click", closeDetails);
  overlay.addEventListener("click", function (e) { if (e.target === overlay) closeDetails(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && overlay.classList.contains("open")) closeDetails();
  });
})();
