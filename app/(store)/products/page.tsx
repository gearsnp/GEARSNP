import { permanentRedirect } from "next/navigation";

// The product listing lives at /shop. This used to be a placeholder page with
// fake products; send anyone with an old /products link to the real shop.
export default function ProductsPage() {
  permanentRedirect("/shop");
}
