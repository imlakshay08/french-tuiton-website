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

/* Opens the buyer's UPI app with the amount pre-filled.
   On desktop (no UPI app), it will just show the UPI ID so
   they can pay manually from their phone. */
function buyNow(productName, amount) {
  var upiLink =
    "upi://pay?pa=" + encodeURIComponent(UPI_ID) +
    "&pn=" + encodeURIComponent(SHOP_NAME) +
    "&am=" + amount +
    "&cu=INR" +
    "&tn=" + encodeURIComponent(productName);

  window.location.href = upiLink;

  // Fallback for desktop browsers that can't open upi:// links
  setTimeout(function () {
    alert(
      "If nothing opened, pay Rs " + amount + " via UPI to:\n\n" +
      UPI_ID + "\n\n" +
      "Then send a screenshot + \"" + productName + "\" on WhatsApp or Instagram to get your PDF."
    );
  }, 800);
}
