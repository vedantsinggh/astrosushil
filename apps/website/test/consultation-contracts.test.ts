import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  ConsultationBookingPayload,
  ConsultationMode,
  ConsultationPlan,
  ConsultationSlot,
} from '../src/types/consultation';

test('consultation booking payload preserves the backend mode and scheduled slot contract', () => {
  const mode: ConsultationMode = 'video';
  const slot: ConsultationSlot = { startTime: '10:00', endTime: '10:30' };
  const payload: ConsultationBookingPayload = {
    consultationId: 'consultation-id',
    mode: 'VIDEO',
    date: '2026-12-24',
    slot: `${slot.startTime}-${slot.endTime}`,
    name: 'Synthetic Customer',
    phone: '+919999999999',
    dob: '1990-01-01',
    tob: '10:00',
    pob: 'Synthetic City',
    notes: '',
    currency: 'INR',
    exchangeRate: 1,
  };
  assert.equal(payload.mode, mode.toUpperCase());
  assert.equal(payload.slot, '10:00-10:30');
});

test('message consultations may omit date and slot while retaining the selected plan', () => {
  const plan: ConsultationPlan = {
    id: 'plan-id',
    title: 'Message consultation',
    mode: 'message',
    responseDays: 2,
  };
  const payload: ConsultationBookingPayload = {
    consultationId: plan.id ?? '',
    mode: 'MESSAGE',
    name: 'Synthetic Customer',
    phone: '+919999999999',
    dob: '1990-01-01',
    tob: '10:00',
    pob: 'Synthetic City',
    notes: '',
    currency: 'INR',
    exchangeRate: 1,
  };
  assert.equal(plan.mode, 'message');
  assert.equal(payload.date, undefined);
  assert.equal(payload.slot, undefined);
});
