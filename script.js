/* =========================================================
   CONFIG — edit these two lines to match your details
   ========================================================= */
const UPI_ID = "yourupi@bank";          // <-- replace with your real UPI ID (e.g. 8851137555@upi)
const SHOP_NAME = "French Worksheet Hub";

/* Mobile nav toggle */
document.addEventListener('DOMContentLoaded', function () {
  var toggle = document.getElementById('nav-toggle');
  var nav = document.getElementById('site-nav');
  if (toggle && nav) {
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'site-nav');
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });
  }

  initReveal();
});

/* Fade elements in as they scroll into view (progressive enhancement —
   if IntersectionObserver is missing, everything just shows immediately). */
function initReveal() {
  var items = document.querySelectorAll('.reveal:not(.is-visible)');
  if (!('IntersectionObserver' in window)) {
    items.forEach(function (el) { el.classList.add('is-visible'); });
    return;
  }
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  items.forEach(function (el) { observer.observe(el); });
}

/* Buy flow:
   - On phones: tries to open the buyer's UPI app directly, with a
     QR-code modal as backup if that doesn't work.
   - On desktop: shows the QR-code modal straight away, so they can
     scan it with their phone's UPI app. */
function buyNow(productName, amount) {
  var upiLink =
    "upi://pay?pa=" + encodeURIComponent(UPI_ID) +
    "&pn=" + encodeURIComponent(SHOP_NAME) +
    "&am=" + amount +
    "&cu=INR" +
    "&tn=" + encodeURIComponent(productName);

  var isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  if (isMobile) {
    window.location.href = upiLink;
    setTimeout(function () { showPaymentModal(productName, amount, upiLink); }, 1200);
  } else {
    showPaymentModal(productName, amount, upiLink);
  }
}

function showPaymentModal(productName, amount, upiLink) {
  var existing = document.getElementById("payment-modal");
  if (existing) existing.remove();

  var qrUrl = "https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=" + encodeURIComponent(upiLink);

  var overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "payment-modal";
  overlay.innerHTML =
    '<div class="modal-box">' +
      '<button class="modal-close" aria-label="Close">&times;</button>' +
      "<h3>" + productName + "</h3>" +
      '<div class="modal-amount">₹' + amount + "</div>" +
      '<img src="' + qrUrl + '" alt="UPI QR code for payment" width="220" height="220">' +
      '<div class="upi-id">' + UPI_ID + "</div>" +
      '<p class="modal-steps">Scan this with any UPI app (GPay, PhonePe, Paytm) — or pay to the UPI ID above. Then send your payment screenshot and "' + productName + '" on WhatsApp to get your PDF.</p>' +
      '<a href="https://wa.me/918851137555" target="_blank" rel="noopener" class="btn btn-primary" style="width:100%; justify-content:center;">Message on WhatsApp</a>' +
    "</div>";

  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Payment for " + productName);

  var lastFocused = document.activeElement;
  document.body.appendChild(overlay);

  function close() {
    document.removeEventListener("keydown", onKeydown);
    overlay.remove();
    if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
  }

  function onKeydown(e) {
    if (e.key === "Escape") { close(); return; }
    if (e.key === "Tab") {
      // simple focus trap within the modal
      var focusable = overlay.querySelectorAll('button, a[href]');
      if (!focusable.length) return;
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  overlay.addEventListener("click", function (e) {
    if (e.target === overlay || e.target.classList.contains("modal-close")) close();
  });
  document.addEventListener("keydown", onKeydown);

  var closeBtn = overlay.querySelector(".modal-close");
  if (closeBtn) closeBtn.focus();
}

/* Builds product cards from PRODUCTS (see products.js).
   onlyFeatured = true  -> shows only items marked featured: true
   onlyFeatured = false -> shows everything (used on the Shop page) */
function renderProducts(containerId, onlyFeatured) {
  var container = document.getElementById(containerId);
  if (!container || typeof PRODUCTS === "undefined") return;

  var items = onlyFeatured ? PRODUCTS.filter(function (p) { return p.featured; }) : PRODUCTS;
  var stamps = ["Bien ✓", "Bravo ✓", "Top !", "Net ✓", "9/10"];

  container.innerHTML = items.map(function (p, i) {
    var priceHtml = p.oldPrice
      ? '<span class="price-old">₹' + p.oldPrice + '</span><span class="price-now">₹' + p.price + '</span>'
      : '<span class="price-now">₹' + p.price + '</span>';

    var thumb =
      '<div class="product-thumb" aria-hidden="true">' +
        '<div class="thumb-head">' +
          '<span class="thumb-label">Exercice</span>' +
          '<span class="thumb-stamp">' + stamps[i % stamps.length] + '</span>' +
        '</div>' +
        '<span class="thumb-row"><span class="thumb-blank"></span></span>' +
        '<span class="thumb-row short"><span class="thumb-blank"></span></span>' +
      '</div>';

    return (
      '<div class="product-card reveal">' +
        thumb +
        '<span class="tag">' + p.tag + '</span>' +
        '<h3>' + p.title + '</h3>' +
        '<p>' + p.desc + '</p>' +
        '<div class="product-price">' +
          '<div>' + priceHtml + '</div>' +
          '<button class="btn btn-buy" onclick="buyNow(\'' + p.title.replace(/'/g, "\\'") + '\', ' + p.price + ')">Buy now</button>' +
        '</div>' +
      '</div>'
    );
  }).join('');
}
