import { roleHome as defaultRoleHome } from "../utils/format.js";

const demoMenus = {
  patient: [
    { id: "patient-chat", parent_id: null, role: "patient", path: "/patient/chat", label: "Chatbot", icon: "chat", position: 1 },
    { id: "patient-forum", parent_id: null, role: "patient", path: "/patient/forum", label: "Community", icon: "user", position: 2 },
    { id: "patient-consent", parent_id: null, role: "patient", path: "/patient/consent", label: "Settings", icon: "settings", position: 3 },
    { id: "patient-body-map", parent_id: "patient-chat", role: "patient", path: "/patient/body-map", label: "Body map", icon: "body", position: 1 },
  ],
  doctor: [
    { id: "doctor-dashboard", parent_id: null, role: "doctor", path: "/doctor/dashboard", label: "Triage queue", icon: "dashboard", position: 1 },
    { id: "doctor-chat", parent_id: null, role: "doctor", path: "/doctor/chat", label: "Patient threads", icon: "chat", position: 2 },
    { id: "doctor-questions", parent_id: null, role: "doctor", path: "/doctor/questions", label: "My questions", icon: "spark", position: 4 },
    { id: "doctor-forum", parent_id: null, role: "doctor", path: "/doctor/forum", label: "Community", icon: "user", position: 3 },
  ],
  admin: [
    { id: "admin-dashboard", parent_id: null, role: "admin", path: "/admin/dashboard", label: "Operations", icon: "dashboard", position: 1 },
    { id: "admin-security", parent_id: null, role: "admin", path: "/admin/security", label: "Security console", icon: "audit", position: 2 },
    { id: "admin-forum", parent_id: null, role: "admin", path: "/admin/forum", label: "Forum moderation", icon: "chat", position: 3 },
    { id: "admin-evaluation", parent_id: null, role: "admin", path: "/admin/evaluation", label: "RAG evaluation", icon: "evaluation", position: 4 },
  ],
};
const allowedIcons = new Set(["activity", "audit", "body", "chat", "dashboard", "evaluation", "settings", "spark", "user"]);

export function demoMenuForRole(role) {
  return (demoMenus[role] || []).map((item) => ({ ...item }));
}

function registered(item, routeRegistry) {
  return typeof item?.path === "string" && routeRegistry[item.path]?.[0] === item.role;
}

export function menuForUser(user, routeRegistry, { demo = false } = {}) {
  const source = Array.isArray(user?.menu) && user.menu.length
    ? user.menu
    : demo ? demoMenuForRole(user?.role) : [];
  const byId = new Map(source.filter((item) => item && typeof item.id === "string").map((item) => [item.id, item]));
  const valid = source.filter((item) => item?.role === user?.role && registered(item, routeRegistry) && (!item.icon || allowedIcons.has(item.icon)));
  const validById = new Map(valid.map((item) => [item.id, item]));
  const validAncestor = (item, visited = new Set()) => {
    if (!item || visited.has(item.id)) return false;
    if (item.parent_id == null) return true;
    const parent = validById.get(item.parent_id);
    if (!parent || parent.role !== item.role) return false;
    visited.add(item.id);
    return validAncestor(parent, visited);
  };
  return valid
    .filter((item) => item.parent_id == null || byId.has(item.parent_id))
    .filter((item) => validAncestor(item))
    .map((item) => ({ ...item, icon: allowedIcons.has(item.icon) ? item.icon : "spark" }))
    .sort((a, b) => Number(a.position || 0) - Number(b.position || 0) || a.label.localeCompare(b.label));
}

export function menuTree(items) {
  const nodes = new Map(items.map((item) => [item.id, { ...item, children: [] }]));
  const roots = [];
  for (const item of items) {
    const node = nodes.get(item.id);
    const parent = item.parent_id && nodes.get(item.parent_id);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (list) => list.sort((a, b) => Number(a.position || 0) - Number(b.position || 0) || a.label.localeCompare(b.label));
  sort(roots);
  for (const node of nodes.values()) sort(node.children);
  return roots;
}

export function allowedMenuPaths(items) {
  return new Set(items.map((item) => item.path));
}

export function isPathAllowed(path, items) {
  const allowed = allowedMenuPaths(items);
  return allowed.has(path);
}

export function currentMenuItem(path, items) {
  const tree = menuTree(items);
  for (const parent of tree) {
    if (parent.path === path) return { item: parent, parent };
    const child = parent.children.find((item) => item.path === path);
    if (child) return { item: child, parent };
  }
  return null;
}

export function menuHome(items, role) {
  const roots = menuTree(items);
  return roots[0]?.path || defaultRoleHome(role);
}
