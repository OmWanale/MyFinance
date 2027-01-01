import { Card, CardContent, CardHeader } from "@/components/ui/card";

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <Card key={index}>
            <CardHeader className="pb-2">
              <div className="h-3.5 w-24 animate-pulse rounded bg-muted" />
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="h-7 w-28 animate-pulse rounded bg-muted" />
              <div className="h-3 w-20 animate-pulse rounded bg-muted" />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="pt-6">
            <div className="h-72 animate-pulse rounded-lg bg-muted/70" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="h-72 animate-pulse rounded-lg bg-muted/70" />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="pt-6">
            <div className="h-56 animate-pulse rounded-lg bg-muted/70" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="h-56 animate-pulse rounded-lg bg-muted/70" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
