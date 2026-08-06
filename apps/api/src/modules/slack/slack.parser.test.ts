import assert from "node:assert/strict";
import test from "node:test";

import { parseSlackLeadFields, parseSlackLeadMessage } from "./slack.parser.js";

test("parseSlackLeadMessage reads required Portuguese fields", () => {
  const parsed = parseSlackLeadMessage("nome: Maria Silva\nnumero: +1 555 123 4567\nendereco: 123 Main St");

  assert.deepEqual(parsed, {
    address: "123 Main St",
    fields: {
      endereco: "123 Main St",
      nome: "Maria Silva",
      numero: "+1 555 123 4567",
    },
    name: "Maria Silva",
    phone: "+1 555 123 4567",
  });
});

test("parseSlackLeadFields reads accented Portuguese labels", () => {
  const parsed = parseSlackLeadFields("Nome: Alina Apteker\nNumero: (617) 201-9989\nEndereço: 175 Ruggles Ave", []);

  assert.deepEqual(parsed?.values, {
    "contact.address.street": "175 Ruggles Ave",
    "contact.fullName": "Alina Apteker",
    "contact.phone": "(617) 201-9989",
  });
});

test("parseSlackLeadFields splits accented Portuguese labels on the same line", () => {
  const parsed = parseSlackLeadFields("Nome: Alina Apteker Numero: (617) 201-9989 Endereço: 175 Ruggles Ave", []);

  assert.deepEqual(parsed?.values, {
    "contact.address.street": "175 Ruggles Ave",
    "contact.fullName": "Alina Apteker",
    "contact.phone": "(617) 201-9989",
  });
});

test("parseSlackLeadFields accepts common phone label variants", () => {
  const parsed = parseSlackLeadFields("Cliente: Alina Apteker\nTel: (617) 201-9989\nEnd: 175 Ruggles Ave", []);

  assert.deepEqual(parsed?.values, {
    "contact.address.street": "175 Ruggles Ave",
    "contact.fullName": "Alina Apteker",
    "contact.phone": "(617) 201-9989",
  });
});

test("parseSlackLeadFields keeps partial contact fields for lead creation", () => {
  const parsed = parseSlackLeadFields("Nome: Alina Apteker", []);

  assert.deepEqual(parsed?.values, {
    "contact.fullName": "Alina Apteker",
  });
});

test("parseSlackLeadMessage ignores incomplete messages", () => {
  assert.equal(parseSlackLeadMessage("nome: Maria Silva\nnumero: +1 555 123 4567"), null);
});

test("parseSlackLeadFields maps optional CRM fields", () => {
  const parsed = parseSlackLeadFields("nome: Maria Silva\nemail: maria@example.com\ncep: 12345\norcamento: 5000", [{ label: "orcamento", target: "lead.customFields.budget" }]);

  assert.deepEqual(parsed?.values, {
    "contact.address.postalCode": "12345",
    "contact.email": "maria@example.com",
    "contact.fullName": "Maria Silva",
    "lead.customFields.budget": "5000",
  });
});

test("parseSlackLeadFields cleans Slack email and phone markup", () => {
  const parsed = parseSlackLeadFields("name: Maria Silva\nphone: <tel:+15551234567|+1 555 123 4567>\nemail: <mailto:maria@example.com|maria@example.com>\nzip: 12345", []);

  assert.deepEqual(parsed?.values, {
    "contact.address.postalCode": "12345",
    "contact.email": "maria@example.com",
    "contact.fullName": "Maria Silva",
    "contact.phone": "+1 555 123 4567",
  });
});

test("parseSlackLeadFields splits known fields on the same line", () => {
  const parsed = parseSlackLeadFields("email: emailteste123@email.com name: Maria Silva\ntelefone: +1 55 123 4567\ncep: 123", []);

  assert.deepEqual(parsed?.values, {
    "contact.address.postalCode": "123",
    "contact.email": "emailteste123@email.com",
    "contact.fullName": "Maria Silva",
    "contact.phone": "+1 55 123 4567",
  });
});
