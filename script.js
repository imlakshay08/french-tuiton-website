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
    toggle.addEventListener('click', function () {
      nav.classList.toggle('open');
    });
  }
});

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

  document.body.appendChild(overlay);

  overlay.addEventListener("click", function (e) {
    if (e.target === overlay || e.target.classList.contains("modal-close")) {
      overlay.remove();
    }
  });
}

/* Builds product cards from PRODUCTS (see products.js).
   onlyFeatured = true  -> shows only items marked featured: true
   onlyFeatured = false -> shows everything (used on the Shop page) */
function renderProducts(containerId, onlyFeatured) {
  var container = document.getElementById(containerId);
  if (!container || typeof PRODUCTS === "undefined") return;

  var items = onlyFeatured ? PRODUCTS.filter(function (p) { return p.featured; }) : PRODUCTS;

  container.innerHTML = items.map(function (p) {
    var priceHtml = p.oldPrice
      ? '<span class="price-old">₹' + p.oldPrice + '</span><span class="price-now">₹' + p.price + '</span>'
      : '<span class="price-now">₹' + p.price + '</span>';

    return (
      '<div class="product-card">' +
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
