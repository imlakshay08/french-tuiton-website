/* =========================================================
   CONFIG
   ========================================================= */
const SHOP_NAME = "French Worksheet Hub";

// Base URL of the Rails backend. Update this single line whenever
// the backend's address changes (e.g. after deploying to Railway).
const API_BASE = "https://worksheet-store-backend-production.up.railway.app";

let phoneIti = null; // intl-tel-input instance, set up on load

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
    toggle.addEventListener("click", function () { nav.classList.toggle("open"); });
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
}

/* =========================================================
   OPEN / CLOSE
   ========================================================= */
function openCheckout(slug, title, price) {
  var overlay = document.getElementById("checkout-overlay");
  if (!overlay) return;

  document.getElementById("checkout-slug").value = slug;
  document.getElementById("checkout-product").textContent = title;
  document.getElementById("checkout-amount").textContent = "₹" + price;
  document.getElementById("checkout-amount-btn").textContent = "₹" + price;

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

  // Basic front-end validation
  if (!payload.name) { return showError("Please enter your full name."); }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) { return showError("Please enter a valid email address."); }
  if (phoneInput.value.replace(/\D/g, "").length < 5) { return showError("Please enter a valid phone number."); }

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
        return (
          '<div class="product-card">' +
            "<h3>" + escapeHtml(p.title) + "</h3>" +
            "<p>" + escapeHtml(p.description) + "</p>" +
            '<div class="product-price">' +
              '<div><span class="price-now">₹' + escapeHtml(p.price) + "</span></div>" +
              '<button class="btn btn-buy" type="button"' +
                ' data-slug="' + escapeHtml(p.slug) + '"' +
                ' data-title="' + escapeHtml(p.title) + '"' +
                ' data-price="' + escapeHtml(p.price) + '">Buy now</button>' +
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
    openCheckout(btn.dataset.slug, btn.dataset.title, btn.dataset.price);
  }
});
