import { isOpenAt } from './time.js';

export function buildReport(store, tenant, { now = new Date(), days = 30 } = {}) {
  const from = new Date(now.getTime() - days * 86400000).toISOString();
  const to = now.toISOString();
  const s = store.stats(tenant.id, from, to);
  const afterHours = s.inboundTimes.filter((t) => !isOpenAt(tenant, new Date(t))).length;
  const decided = s.attended + s.noShow;
  return {
    period: { from, to, days },
    patientsContacted: s.contacts,
    messagesReceived: s.inbound,
    handledAutomatically: s.autoHandled,
    passedToStaff: s.escalated,
    afterHoursMessages: afterHours,
    appointmentsBooked: s.booked,
    appointmentsCancelled: s.cancelled,
    noShowRate: decided ? Math.round((s.noShow / decided) * 100) : null,
    // Assumption, adjustable per tenant: minutes of staff time per automatically handled message.
    estimatedStaffHoursSaved: Math.round((s.autoHandled * (tenant.minutesPerHandledMessage ?? 2)) / 6) / 10,
  };
}

export function formatReport(tenant, r) {
  return [
    `${tenant.name}: last ${r.period.days} days`,
    `Patients who contacted us: ${r.patientsContacted}`,
    `Messages received: ${r.messagesReceived} (${r.afterHoursMessages} outside opening hours)`,
    `Answered automatically: ${r.handledAutomatically}`,
    `Passed to your team: ${r.passedToStaff}`,
    `Appointments booked: ${r.appointmentsBooked} (cancelled: ${r.appointmentsCancelled})`,
    `No-show rate: ${r.noShowRate === null ? 'not enough data (mark visits as attended / no_show)' : r.noShowRate + '%'}`,
    `Estimated staff time saved: ${r.estimatedStaffHoursSaved} hours`,
  ].join('\n');
}
