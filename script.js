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

/* ---------- small HTML-escaping helper ---------- */
function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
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
  }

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

    // Validate the form, create our Order + a PayPal order, hand its id back.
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
      showError("PayPal couldn't complete the payment. Please try again, or use the option above.");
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
    product_slug: document.getElementById("checkout-slug").value,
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
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) { showError("Please enter a valid email address."); return null; }
  if (phoneInput.value.replace(/\D/g, "").length < 5) { showError("Please enter a valid phone number."); return null; }

  return payload;
}

/* =========================================================
   OPEN / CLOSE
   ========================================================= */
function openCheckout(slug, title, price, priceUsd) {
  var overlay = document.getElementById("checkout-overlay");
  if (!overlay) return;

  paypalLocalOrderId = null;
  document.getElementById("checkout-slug").value = slug;
  document.getElementById("checkout-product").textContent = title;
  document.getElementById("checkout-amount").textContent = "₹" + price;
  document.getElementById("checkout-amount-btn").textContent = "₹" + price;

  // Show the PayPal rail only when this worksheet has an international price.
  var paypalSection = document.getElementById("paypal-section");
  if (paypalSection) {
    if (priceUsd) {
      document.getElementById("paypal-amount").textContent = "$" + priceUsd;
      paypalSection.hidden = false;
    } else {
      paypalSection.hidden = true;
    }
  }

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
}

/* =========================================================
   PRODUCT GRID
   ========================================================= */
function renderProducts(containerId) {
  var container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = '<p style="color:var(--ink-soft);">Loading worksheets…</p>';

  fetch(API_BASE + "/products", { headers: { "ngrok-skip-browser-warning": "true" } })
    .then(function (res) {
      if (!res.ok) throw new Error("Bad response");
      return res.json();
    })
    .then(function (products) {
      if (!products.length) {
        container.innerHTML = '<p style="color:var(--ink-soft);">No worksheets available right now — check back soon!</p>';
        return;
      }

      container.innerHTML = products.map(function (p) {
        var level = (p.level == null ? "" : String(p.level)).trim();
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
            "<p>" + escapeHtml(p.description) + "</p>" +
            '<div class="product-price">' +
              '<div><span class="price-now">₹' + escapeHtml(p.price) + "</span></div>" +
              '<button class="btn btn-buy" type="button"' +
                ' data-slug="' + escapeHtml(p.slug) + '"' +
                ' data-title="' + escapeHtml(p.title) + '"' +
                ' data-price="' + escapeHtml(p.price) + '"' +
                ' data-price-usd="' + escapeHtml(p.price_usd == null ? "" : p.price_usd) + '">Buy now</button>' +
            "</div>" +
          "</div>"
        );
      }).join("");
    })
    .catch(function () {
      container.innerHTML = '<p style="color:var(--ink-soft);">Couldn\'t load worksheets right now. Please refresh, or message us on WhatsApp if this keeps happening.</p>';
    });
}

/* Open the checkout when any "Buy now" button is clicked (works for cards
   added dynamically, on both the homepage and the shop page). */
document.addEventListener("click", function (e) {
  var btn = e.target.closest(".btn-buy");
  if (btn && btn.dataset.slug) {
    openCheckout(btn.dataset.slug, btn.dataset.title, btn.dataset.price, btn.dataset.priceUsd);
  }
});
