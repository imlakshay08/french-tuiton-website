/* =========================================================
   CONFIG
   ========================================================= */
const SHOP_NAME = "French Worksheet Hub";

// Base URL of the Rails backend. Update this single line whenever
// the backend's address changes (e.g. after deploying to Railway).
const API_BASE = "https://worksheet-store-backend-production.up.railway.app";

/* Mobile nav toggle */
document.addEventListener('DOMContentLoaded', function () {
  var toggle = document.getElementById('nav-toggle');
  var nav = document.getElementById('site-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      nav.classList.toggle('open');
    });
  }
});

/* Sends the buyer to a fresh Razorpay checkout for this product slug.
   This calls our own backend to create the order + Razorpay session,
   then opens Razorpay's real checkout popup. */
function buyNow(slug) {
  fetch(API_BASE + "/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true"
    },
    body: JSON.stringify({ product_slug: slug, email: promptForEmail() })
  })
    .then(function (res) { return res.json(); })
    .then(function (data) {
      if (data.error) {
        alert("Sorry, this worksheet isn't available right now.");
        return;
      }

      var options = {
        key: data.razorpay_key_id,
        amount: data.amount,
        currency: "INR",
        name: SHOP_NAME,
        description: data.product_title,
        order_id: data.razorpay_order_id,
        handler: function () {
          alert("Payment received! Check your email shortly for the download link.");
        },
        theme: { color: "#c1432e" }
      };

      var rzp = new Razorpay(options);
      rzp.open();
    })
    .catch(function (err) {
      console.error("Checkout error:", err);
      alert("Something went wrong starting checkout. Please try again.");
    });
}

function promptForEmail() {
  var email = window.prompt("Enter your email — we'll send the worksheet there:");
  return email || "";
}

/* Fetches active products from the backend and renders them as cards.
   onlyFeatured isn't supported by the backend yet (it returns all
   active products) so for now the homepage and shop page both show
   the same list; we can add a "featured" flag server-side later. */
function renderProducts(containerId) {
  var container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = '<p style="color:var(--ink-soft);">Loading worksheets…</p>';

  fetch(API_BASE + "/products", {
    headers: { "ngrok-skip-browser-warning": "true" }
  })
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
            '<h3>' + p.title + '</h3>' +
            '<p>' + p.description + '</p>' +
            '<div class="product-price">' +
              '<div><span class="price-now">₹' + p.price + '</span></div>' +
              '<button class="btn btn-buy" onclick="buyNow(\'' + p.slug.replace(/'/g, "\\'") + '\')">Buy now</button>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    })
    .catch(function () {
      container.innerHTML = '<p style="color:var(--ink-soft);">Couldn\'t load worksheets right now. Please refresh, or message us on WhatsApp if this keeps happening.</p>';
    });
}
