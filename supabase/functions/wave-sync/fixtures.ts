// Shaped like a real Wave answer; the couple and amounts are made up (the repo is public).
export const INVOICE_NODE = {
  id: "inv-1", status: "SENT", invoiceNumber: "270101", title: "Wedding Music Invoice", modifiedAt: "2027-01-02T10:00:00.000Z",
  dueDate: "2027-05-01", customer: { name: "Ana Smith and Ben Jones" },
  total: { value: "3,000.00" }, subtotal: { value: "3,100.00" }, amountDue: { value: "1,500.00" },
  pdfUrl: "https://accounting.waveapps.com/x.pdf", viewUrl: "https://accounting.waveapps.com/view",
  items: [
    { product: { name: "PA Speaker" }, description: "Powered speaker\n", quantity: "2", unitPrice: "250" },
    { product: { name: "Dance Party DJ Set" }, description: "Until 10pm", quantity: "1", unitPrice: "2,600" },
  ],
  discounts: [{ name: "**bonus uplights**", amount: "100" }],
  payments: [
    { id: "p2", paymentDate: "2027-01-05", amount: "500", memo: "", paymentMethod: "BANK_TRANSFER", state: "PAID", transactionType: "SALE" },
    { id: "p1", paymentDate: "2027-01-01", amount: "1000", memo: "Paid via venmo\n", paymentMethod: "CASH", state: "PAID", transactionType: "SALE" },
    { id: "p3", paymentDate: "2027-01-06", amount: "999", memo: "", paymentMethod: "CREDIT_CARD", state: "FAILED", transactionType: "SALE" },
  ],
};
