import type { Metadata } from "next";

import { MenuAdmin } from "@/components/menu-admin";

export const metadata: Metadata = {
  title: "Menu and schedule",
};

export default function MenuPage() {
  return <MenuAdmin />;
}
