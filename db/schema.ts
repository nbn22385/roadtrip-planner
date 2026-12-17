import { boolean, integer, jsonb, pgTable, real, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const places = pgTable("places", {
  guid: text("guid").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  normalizedType: text("normalized_type").notNull().default("other"),
  latitude: real("latitude").notNull(),
  longitude: real("longitude").notNull(),
  country: text("country"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  amenities: jsonb("amenities").$type<string[]>().notNull().default([]),
  openStatus: text("open_status"),
  overnightPermission: text("overnight_permission").notNull().default("unknown"),
  sourcePayload: jsonb("source_payload").$type<Record<string, unknown>>().notNull().default({}),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
});

export const collectionAreas = pgTable("collection_areas", {
  id: text("id").primaryKey(),
  south: real("south").notNull(),
  west: real("west").notNull(),
  north: real("north").notNull(),
  east: real("east").notNull(),
  categories: jsonb("categories").$type<string[]>().notNull(),
  complete: boolean("complete").notNull().default(false),
  requestCount: integer("request_count").notNull().default(0),
  collectedAt: timestamp("collected_at", { withTimezone: true }).notNull().defaultNow(),
  pendingBounds: jsonb("pending_bounds").$type<Array<{ south: number; west: number; north: number; east: number; depth: number }>>().notNull().default([]),
  placesFound: integer("places_found").notNull().default(0),
  unresolvedClusters: integer("unresolved_clusters").notNull().default(0),
});

export const trips = pgTable("trips", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  startLabel: text("start_label").notNull(),
  destinationLabel: text("destination_label").notNull(),
  startLatitude: real("start_latitude"),
  startLongitude: real("start_longitude"),
  destinationLatitude: real("destination_latitude"),
  destinationLongitude: real("destination_longitude"),
  maxDriveMinutes: integer("max_drive_minutes").notNull().default(240),
  routeProfile: text("route_profile").notNull().default("driving"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tripDays = pgTable("trip_days", {
  id: uuid("id").defaultRandom().primaryKey(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  dayNumber: integer("day_number").notNull(),
  startLabel: text("start_label"),
  endLabel: text("end_label"),
  plannedDriveMinutes: integer("planned_drive_minutes"),
  routeGeometry: jsonb("route_geometry"),
});

export const tripStops = pgTable("trip_stops", {
  id: uuid("id").defaultRandom().primaryKey(),
  tripDayId: uuid("trip_day_id").notNull().references(() => tripDays.id, { onDelete: "cascade" }),
  placeGuid: text("place_guid").references(() => places.guid, { onDelete: "set null" }),
  stopOrder: integer("stop_order").notNull().default(1),
  isSelected: boolean("is_selected").notNull().default(false),
  notes: text("notes"),
  placeSnapshot: jsonb("place_snapshot").$type<Record<string, unknown>>(),
});

export const placePreferences = pgTable("place_preferences", {
  placeType: text("place_type").primaryKey(),
  level: text("level").notNull().default("neutral"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
