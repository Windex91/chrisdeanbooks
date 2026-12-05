// Public request resource limit, not an inventory or historical order limit.
// Keep 100+ book orders possible while bounding parcel planner CPU/memory.
export const MAX_PHYSICAL_UNITS=200;
export const PHYSICAL_LIMIT_MESSAGE=`Maximum quantity exceeded: automatic checkout supports up to ${MAX_PHYSICAL_UNITS} physical books or Special Packs per order. Please contact the author for larger orders.`;
