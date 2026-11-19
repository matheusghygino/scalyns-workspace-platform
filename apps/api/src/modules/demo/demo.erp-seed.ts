import {
  erpCustomers, erpExpenseCategories, erpExpenses, erpInventoryBalance, erpInventoryMovements,
  erpInvoiceItems, erpInvoices, erpItemCategories, erpItems, erpOrderItems, erpOrders,
  erpPayments, erpQuoteItems, erpQuotes, erpSettings, erpVendors, type db,
} from "@scalyns/db";
import { calculateDocumentTotals, centsToMoney, moneyToCents } from "@scalyns/erp-domain";
import type { DemoLocale } from "./demo.policy.js";

/** Fictional, financially reconciled data, relative to the day the visitor enters. */
export async function seedErpDemoWorkspace(database: typeof db, context: { membershipId: string; workspaceId: string; locale: DemoLocale }): Promise<void> {
  const { membershipId, workspaceId, locale } = context;
  const pt = locale === "pt-BR";
  const currency = pt ? "BRL" : "USD";
  const label = (en: string, br: string) => pt ? br : en;
  const date = (offset: number) => { const value = new Date(); value.setUTCHours(12, 0, 0, 0); value.setUTCDate(value.getUTCDate() + offset); return value; };
  const monthDay = (day: number) => { const value = date(0); value.setUTCDate(Math.min(day, value.getUTCDate())); return value; };
  const previousMonth = date(0); previousMonth.setUTCDate(0); previousMonth.setUTCHours(12, 0, 0, 0);
  const note = label("Fictional demo data. No real transaction or external delivery.", "Dados fictícios de demonstração. Sem transação real ou envio externo.");
  await database.insert(erpSettings).values({ workspaceId, companyDisplayName: label("Atlas Services — Demo", "Atlas Serviços — Demo"), defaultCurrency: currency, defaultDueDays: 15, billingEmail: "billing@example.test" });

  const customerNames = pt ? ["Orion Engenharia", "Horizonte Comércio", "Clínica Aurora", "Café Alameda", "Condomínio Jardim", "Marina Costa"] : ["Orion Engineering", "Horizon Trading", "Aurora Clinic", "Maple Cafe", "Garden Residences", "Morgan Parker"];
  const customers = await database.insert(erpCustomers).values(customerNames.map((displayName, index) => ({ workspaceId, displayName, billingName: displayName, customerType: index === 5 ? "person" : "company", primaryEmail: `customer${index + 1}@example.test`, ownerMembershipId: membershipId, notes: note }))).returning();
  const vendors = await database.insert(erpVendors).values([label("North Supply", "Norte Suprimentos"), label("Connect Equipment", "Conecta Equipamentos"), label("Prime Services", "Prime Serviços")].map((displayName, index) => ({ workspaceId, displayName, primaryEmail: `vendor${index + 1}@example.test`, ownerMembershipId: membershipId, notes: note }))).returning();
  const categories = await database.insert(erpItemCategories).values([label("Equipment", "Equipamentos"), label("Supplies", "Suprimentos"), label("Services", "Serviços")].map((name, index) => ({ workspaceId, name, color: ["#3478f6", "#00b989", "#8062e8"][index] }))).returning();
  const catalog = [
    { name: label("Network equipment", "Equipamento de rede"), price: "1250.00", cost: "780.00", stock: 18, reorder: 4, category: 0 },
    { name: label("Maintenance kit", "Kit de manutenção"), price: "450.00", cost: "190.00", stock: 3, reorder: 8, category: 1 },
    { name: label("Industrial sensor", "Sensor industrial"), price: "320.00", cost: "140.00", stock: 0, reorder: 5, category: 0 },
    { name: label("Cable set", "Conjunto de cabos"), price: "85.00", cost: "35.00", stock: 42, reorder: 10, category: 1 },
    { name: label("Replacement part", "Peça de reposição"), price: "160.00", cost: null, stock: 6, reorder: 2, category: 1 },
    { name: label("Technical installation", "Instalação técnica"), price: "1800.00", cost: "700.00", stock: null, reorder: null, category: 2 },
    { name: label("Preventive maintenance", "Manutenção preventiva"), price: "650.00", cost: "220.00", stock: null, reorder: null, category: 2 },
    { name: label("Implementation project", "Projeto de implantação"), price: "4200.00", cost: "1800.00", stock: null, reorder: null, category: 2 },
  ];
  const items = await database.insert(erpItems).values(catalog.map((entry, index) => ({ workspaceId, name: entry.name, itemType: entry.stock === null ? "service" : "product", sku: `${entry.stock === null ? "S" : "P"}-${String(index + 1).padStart(4, "0")}`, currency, salesPrice: entry.price, costPrice: entry.cost, trackInventory: entry.stock !== null, reorderPoint: entry.reorder, category: categories[entry.category]!.name, description: note, unit: "each" }))).returning();
  for (const [index, item] of items.entries()) {
    const stock = catalog[index]!.stock;
    if (stock === null) continue;
    await database.insert(erpInventoryBalance).values({ workspaceId, itemId: item.id, quantity: stock });
    await database.insert(erpInventoryMovements).values({ workspaceId, itemId: item.id, type: "in", quantity: stock + 5, balanceBefore: 0, balanceAfter: stock + 5, notes: note, createdByMembershipId: membershipId, createdAt: date(-12) });
    await database.insert(erpInventoryMovements).values({ workspaceId, itemId: item.id, type: "out", quantity: 5, balanceBefore: stock + 5, balanceAfter: stock, notes: label("Sample consumption", "Consumo de exemplo"), createdByMembershipId: membershipId, createdAt: date(-3) });
  }

  const linesFor = (index: number) => {
    const selected = [items[index % items.length]!, items[6]!];
    const totals = calculateDocumentTotals(selected.map((item, order) => ({ quantity: order === 0 ? 2 : 1, unitPrice: item.salesPrice!, discountPercent: index % 3 === 0 ? 5 : 0 })));
    const { lines, ...header } = totals;
    return { header, total: totals.total, lines: lines.map((line, order) => ({ ...line, itemId: selected[order]!.id, name: selected[order]!.name, lineType: selected[order]!.itemType, sortOrder: order })) };
  };
  for (let index = 0; index < 9; index++) {
    const customer = customers[index % customers.length]!;
    const calc = linesFor(index);
    const status = ["draft", "sent", "accepted", "rejected", "converted", "sent", "accepted", "draft", "accepted"][index]!;
    const issuedAt = monthDay(index + 1);
    const [quote] = await database.insert(erpQuotes).values({ workspaceId, customerId: customer.id, customerName: customer.displayName, number: `ORC-${String(index + 1).padStart(4, "0")}`, status, currency, ...calc.header, notes: note, createdByMembershipId: membershipId, createdAt: issuedAt, issuedAt: status === "draft" ? null : issuedAt, acceptedAt: ["accepted", "converted"].includes(status) ? issuedAt : null, rejectedAt: status === "rejected" ? issuedAt : null, rejectedReason: status === "rejected" ? label("Project postponed", "Projeto adiado") : null }).returning();
    await database.insert(erpQuoteItems).values(calc.lines.map((line) => ({ ...line, quoteId: quote!.id })));
    if (index < 5) {
      const orderStatus = ["draft", "confirmed", "fulfilled", "canceled", "confirmed"][index]!;
      const [order] = await database.insert(erpOrders).values({ workspaceId, customerId: customer.id, customerName: customer.displayName, number: `PED-${String(index + 1).padStart(4, "0")}`, status: orderStatus, quoteId: status === "converted" ? quote!.id : null, currency, ...calc.header, notes: note, createdByMembershipId: membershipId, createdAt: issuedAt, confirmedAt: ["confirmed", "fulfilled"].includes(orderStatus) ? issuedAt : null, fulfilledAt: orderStatus === "fulfilled" ? issuedAt : null, canceledAt: orderStatus === "canceled" ? issuedAt : null }).returning();
      await database.insert(erpOrderItems).values(calc.lines.map((line) => ({ ...line, orderId: order!.id })));
    }
  }

  for (let index = 0; index < 12; index++) {
    const customer = customers[index % customers.length]!;
    const calc = linesFor(index);
    const status = ["issued", "partially_paid", "paid", "issued", "partially_paid", "paid", "draft", "void", "issued", "partially_paid", "paid", "issued"][index]!;
    const issuedAt = index >= 8 ? previousMonth : monthDay(index + 1);
    const paidCents = status === "paid" ? moneyToCents(calc.total) : status === "partially_paid" ? moneyToCents(calc.total) / 3n : 0n;
    const paid = centsToMoney(paidCents);
    const [invoice] = await database.insert(erpInvoices).values({ workspaceId, customerId: customer.id, customerName: customer.displayName, billingName: customer.displayName, billingEmail: customer.primaryEmail, number: `INV-${String(index + 1).padStart(4, "0")}`, currency, status, ...calc.header, amountPaid: paid, balanceDue: status === "void" ? "0.00" : centsToMoney(moneyToCents(calc.total) - paidCents), issueDate: status === "draft" ? null : issuedAt, issuedAt: status === "draft" ? null : issuedAt, dueDate: date([-14, -5, -2, 5, 12, 20][index % 6]!), paidAt: status === "paid" ? issuedAt : null, voidedAt: status === "void" ? date(-1) : null, voidReason: status === "void" ? note : null, createdAt: issuedAt, createdByMembershipId: membershipId, notes: note }).returning();
    await database.insert(erpInvoiceItems).values(calc.lines.map((line) => ({ ...line, invoiceId: invoice!.id })));
    if (paidCents > 0n) await database.insert(erpPayments).values({ workspaceId, invoiceId: invoice!.id, amount: paid, paymentDate: issuedAt, createdAt: issuedAt, method: "bank_transfer", reference: `DEMO-${index + 1}`, notes: note, createdByMembershipId: membershipId });
  }

  const expenseCategories = await database.insert(erpExpenseCategories).values([label("Operations", "Operação"), label("Suppliers", "Fornecedores"), label("Infrastructure", "Infraestrutura"), label("Marketing", "Marketing")].map((name) => ({ workspaceId, name }))).returning();
  for (let index = 0; index < 10; index++) {
    const category = expenseCategories[index % expenseCategories.length]!;
    const vendor = vendors[index % vendors.length]!;
    const amount = BigInt(75000 + index * 18500);
    const status = ["open", "partially_paid", "paid", "open", "open", "paid", "draft", "canceled", "open", "paid"][index]!;
    const paid = status === "paid" ? amount : status === "partially_paid" ? amount / 2n : 0n;
    const issuedAt = index > 7 ? previousMonth : monthDay(index + 1);
    await database.insert(erpExpenses).values({ workspaceId, type: "bill", description: `${category.name} — ${vendor.displayName}`, vendorId: vendor.id, vendorName: vendor.displayName, categoryId: category.id, categoryName: category.name, status, currency, amount: centsToMoney(amount), amountPaid: centsToMoney(paid), balanceDue: status === "canceled" ? "0.00" : centsToMoney(amount - paid), issueDate: issuedAt, createdAt: issuedAt, dueDate: date([-7, 4, 10, 17, 25][index % 5]!), paidAt: paid > 0n ? issuedAt : null, canceledAt: status === "canceled" ? date(-1) : null, cancelReason: status === "canceled" ? note : null, paymentMethod: paid > 0n ? "bank_transfer" : null, notes: note, createdByMembershipId: membershipId });
  }
}
