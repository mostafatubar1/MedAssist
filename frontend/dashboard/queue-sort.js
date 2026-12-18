const newest = (a, b) => new Date(b.created_at) - new Date(a.created_at) || a.id.localeCompare(b.id);
const urgencyOrder = { urgent: 0, priority: 1, routine: 2 };
export const queueSort = {
  newest,
  oldest: (a, b) => -newest(a, b),
  status: (a, b) => a.status.localeCompare(b.status) || newest(a, b),
  urgency: (a, b) => (urgencyOrder[a.urgency] ?? 2) - (urgencyOrder[b.urgency] ?? 2) || newest(a, b),
};
