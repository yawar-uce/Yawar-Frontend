import { describe, expect, it } from 'vitest';
import { REQUEST_PRIORITIES, REQUEST_STATUSES, STATUS_REASONS } from './distribution';
import { canCancelRequests, canCreateRequests, canDispatchRequests, canReadRequests, ownRequestsOnly, REQUEST_READ_ROLES, REQUEST_WRITE_ROLES } from './distributionAccess';
import { HOSPITALS, hospitalText } from './hospitals';
import { pendingText, priorityText, requestActionsOf, requestReasonText, requestStatusText, requestStatusTone } from './distributionView';
import { REQUEST_DISPATCHED, REQUEST_PENDING, REQUEST_REJECTED, REQUEST_RESERVED } from './testing/distributionFixtures';

describe('the texts of a request', () => {
  it('names the seven statuses and the three priorities in Spanish', () => {
    expect(REQUEST_STATUSES.map(requestStatusText)).toEqual(['Pendiente', 'Reservada', 'Despachada', 'Entregada', 'Rechazada', 'Cancelada', 'Fallida']);
    expect(REQUEST_PRIORITIES.map(priorityText)).toEqual(['Rutina', 'Urgente', 'Emergencia']);
  });

  it('gives each status a tone, and a neutral one to a status it does not know', () => {
    expect(REQUEST_STATUSES.map(requestStatusTone)).toEqual(['warning', 'info', 'info', 'success', 'danger', 'neutral', 'danger']);
    expect(requestStatusTone('LOST')).toBe('neutral');
    expect(requestStatusText('LOST')).toBe('LOST');
  });

  it('explains every reason of the contract with a sentence of its own', () => {
    const texts = STATUS_REASONS.map(requestReasonText);

    expect(new Set(texts).size).toBe(STATUS_REASONS.length);
    for (const text of texts) expect(text).toMatch(/^[A-ZÁÉÍÓÚ].*\.$/);
    expect(requestReasonText('INSUFFICIENT_STOCK')).toBe('No hay unidades suficientes en el inventario.');
    expect(requestReasonText('RESERVATION_ABANDONED')).toBe('La reserva venció varias veces sin que nadie la despachara. Las unidades volvieron al inventario.');
  });

  it('has a default text for a reason it does not know, also one named like a member of Object', () => {
    for (const reason of ['SOMETHING_NEW', 'constructor']) expect(requestReasonText(reason)).toBe(`Motivo no reconocido por esta versión de la aplicación (${reason}).`);
  });

  it('says what is being waited for, and that a PENDING request without a step waits its turn', () => {
    expect(pendingText({ status: 'PENDING', pendingStep: null })).toBe('En espera de su turno para reservar unidades.');
    expect(pendingText({ status: 'PENDING', pendingStep: 'RESERVE' })).toBe('Se están reservando las unidades.');
    expect(pendingText({ status: 'RESERVED', pendingStep: 'DISPATCH' })).toBe('Se está confirmando el despacho.');
    expect(pendingText({ status: 'DISPATCHED', pendingStep: 'DELIVER' })).toBe('Se está confirmando la entrega.');
    expect(pendingText({ status: 'RESERVED', pendingStep: null })).toBeUndefined();
  });
});

describe('what a request admits', () => {
  it('cancels a PENDING or RESERVED one, dispatches a RESERVED one and delivers a DISPATCHED one', () => {
    expect(requestActionsOf(REQUEST_PENDING)).toEqual({ cancel: true, dispatch: false, deliver: false });
    expect(requestActionsOf(REQUEST_RESERVED)).toEqual({ cancel: true, dispatch: true, deliver: false });
    expect(requestActionsOf(REQUEST_DISPATCHED)).toEqual({ cancel: false, dispatch: false, deliver: true });
    expect(requestActionsOf(REQUEST_REJECTED)).toEqual({ cancel: false, dispatch: false, deliver: false });
  });

  it('admits nothing while a dispatch or a delivery is being confirmed, and still a cancel while units are being reserved', () => {
    expect(requestActionsOf({ status: 'RESERVED', pendingStep: 'DISPATCH' })).toEqual({ cancel: false, dispatch: false, deliver: false });
    expect(requestActionsOf({ status: 'DISPATCHED', pendingStep: 'DELIVER' })).toEqual({ cancel: false, dispatch: false, deliver: false });
    expect(requestActionsOf({ status: 'PENDING', pendingStep: 'RESERVE' }).cancel).toBe(true);
  });
});

describe('the roles', () => {
  const who = (can: (roles: readonly string[]) => boolean) => ['donor', 'recruitment', 'logistics', 'hospital', 'administrator', 'auditor'].filter((role) => can([role]));

  it('follow the role table of the contract', () => {
    expect(who(canReadRequests)).toEqual(['logistics', 'hospital', 'administrator', 'auditor']);
    expect(who(canCreateRequests)).toEqual(['logistics', 'hospital']);
    expect(who(canCancelRequests)).toEqual(['hospital']);
    expect(who(canDispatchRequests)).toEqual(['logistics']);
    expect(who(ownRequestsOnly)).toEqual(['hospital']);
    expect([...REQUEST_READ_ROLES].sort()).toEqual(['administrator', 'auditor', 'hospital', 'logistics']);
    expect([...REQUEST_WRITE_ROLES].sort()).toEqual(['hospital', 'logistics']);
  });
});

describe('the registered hospitals', () => {
  it('are the ones of the configuration of the backend, until RF-24 lists them', () => {
    expect(HOSPITALS.map((hospital) => hospital.code)).toEqual(['quito-hcam', 'guayaquil-htmc']);
  });

  it('are named by the list, and by their code when it does not have them', () => {
    expect(hospitalText('quito-hcam')).toBe('Hospital Carlos Andrade Marín (Quito)');
    expect(hospitalText('cuenca-hvcm')).toBe('cuenca-hvcm');
  });
});
