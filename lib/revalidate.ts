import { revalidatePath } from "next/cache";

/** Refresh every cached storefront page. Call after an admin change succeeds. */
export function revalidateStore() {
  revalidatePath("/", "layout");
}

/** Refresh event pages (tickets-left counts) after a booking changes. */
export function revalidateEvents() {
  revalidatePath("/events", "layout");
}
