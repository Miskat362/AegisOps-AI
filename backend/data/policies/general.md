---
policy_code: POL-GEN-01
category: General
title: Auto-Approval Cap, Fraud Threshold, and Order State Guardrails
window_hours: null
eligible_actions: issue_refund, approve_replacement, reschedule_delivery, reject_request
---
POL-GEN-01 sets the general guardrails for every ticket. The auto-approval cap is BDT 5,000 with a fraud_risk_score below 60. Any refund or replacement above BDT 5,000, or a fraud risk score of 60 or higher, requires Operations Manager HITL approval. Orders that are already REFUNDED or CANCELLED cannot be refunded again.
