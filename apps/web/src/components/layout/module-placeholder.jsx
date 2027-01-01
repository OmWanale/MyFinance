import { Construction } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";

export function ModulePlaceholder({ item }) {
  const Icon = item.icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            {item.label}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {item.description}
          </p>
        </div>
        <Badge variant="secondary">Placeholder Route</Badge>
      </div>

      <Card className="border-dashed">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <CardTitle>{item.label} module is not yet implemented</CardTitle>
          <CardDescription className="max-w-md">
            This navigation destination is reserved as part of the Phase 1
            application foundation. Domain logic, forms, charts, and database
            models will be introduced in future phases.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center pb-6">
          <div className="inline-flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
            <Construction className="h-3.5 w-3.5" aria-hidden="true" />
            <span>No financial data or placeholder metrics are loaded here.</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
