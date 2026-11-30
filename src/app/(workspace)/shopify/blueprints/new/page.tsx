import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth";
import { redirect } from "next/navigation";
import { BriefForm } from "@/features/shopify/blueprint-forms";
import { clientOptions } from "@/features/clients/queries";
import { listStores } from "@/features/shopify/queries";
import { PLANS } from "@/features/shopify/model";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "New store blueprint" };
export const maxDuration = 300; // the research runs after this request's response

export default async function NewBlueprintPage({ searchParams }: PageProps<"/shopify/blueprints/new">) {
  const ws = await requireWorkspace();
  if (!["admin", "project_manager", "marketing"].includes(ws.role)) redirect("/shopify");
  const params = await searchParams;
  const clients = await clientOptions(ws.organization.id);
  const clientId = typeof params.client === "string" && clients.some((c) => c.id === params.client) ? params.client : "";
  const store = clientId ? (await listStores(ws.organization.id, clientId))[0] : undefined;
  return (
    <>
      <PageHeader
        back={{ href: clientId ? `/clients/${clientId}#shopify` : "/shopify?tab=blueprints", label: clientId ? "Client" : "Blueprints" }}
        title="New store blueprint"
        description="Güfi AI researches Shopify's official sites and local providers, follows the Güfi playbook and writes a cited setup plan for this store. You review it before using it."
      />
      <Card className="max-w-3xl">
        <BriefForm
          clients={clients.map((c) => ({ value: c.id, label: c.name }))}
          defaults={{
            client_id: clientId,
            markets: store?.markets.length ? store.markets.join(", ") : "",
            channels: store ? `Storefront: ${store.storefront}; model: ${store.business_model}${store.plan !== "unknown" ? `; current plan: ${PLANS.find((p) => p.value === store.plan)?.label}` : ""}` : "",
            integrations: [store?.custom_apps, store?.apps.length ? `Apps today: ${store.apps.join(", ")}` : null].filter(Boolean).join("; "),
            goals: store?.goals ?? "",
          }}
        />
      </Card>
    </>
  );
}
