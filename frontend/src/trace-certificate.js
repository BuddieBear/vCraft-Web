function bindCertificatePrint() {
  for (const button of document.querySelectorAll("[data-print-certificate]")) {
    button.addEventListener("click", () => {
      window.print();
    });
  }
}

bindCertificatePrint();
