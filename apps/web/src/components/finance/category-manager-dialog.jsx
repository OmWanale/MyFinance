import { useState } from "react";
import { AlertCircle, Archive, Check, Loader2, Pencil, Plus, RotateCcw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth.js";
import {
  archiveCategory,
  createCategory,
  updateCategory
} from "@/services/categories-api.js";

export function CategoryManagerDialog({
  open,
  onOpenChange,
  categories,
  defaultType = "EXPENSE",
  onCategoriesChanged
}) {
  const { getCsrfToken } = useAuth();
  const [filterType, setFilterType] = useState(defaultType);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState("");

  const visibleCategories = categories.filter((c) => c.type === filterType);

  const handleCreate = async (event) => {
    event.preventDefault();
    setError("");
    const trimmed = newName.trim();
    if (!trimmed) {
      setError("Category name is required.");
      return;
    }

    setIsCreating(true);
    try {
      const token = await getCsrfToken();
      await createCategory({ name: trimmed, type: filterType }, token);
      setNewName("");
      await onCategoriesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add category.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleRename = async (categoryId) => {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setError("Category name cannot be empty.");
      return;
    }
    setError("");
    setBusyId(categoryId);
    try {
      const token = await getCsrfToken();
      await updateCategory(categoryId, { name: trimmed }, token);
      setEditingId(null);
      await onCategoriesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename category.");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleArchive = async (category) => {
    setError("");
    setBusyId(category.id);
    try {
      const token = await getCsrfToken();
      if (category.isArchived) {
        await updateCategory(category.id, { isArchived: false }, token);
      } else {
        await archiveCategory(category.id, token);
      }
      await onCategoriesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update category.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Manage categories</DialogTitle>
          <DialogDescription>
            Create, rename, or archive custom income and expense categories.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-end gap-2">
            <div className="w-36 space-y-1.5">
              <Label htmlFor="cat-type-select">Type</Label>
              <Select
                id="cat-type-select"
                value={filterType}
                onChange={(event) => {
                  setFilterType(event.target.value);
                  setEditingId(null);
                  setError("");
                }}
              >
                <option value="INCOME">Income</option>
                <option value="EXPENSE">Expense</option>
              </Select>
            </div>
            <form onSubmit={handleCreate} className="flex flex-1 items-end gap-2">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="new-category-name">New category</Label>
                <Input
                  id="new-category-name"
                  placeholder="e.g. Subscriptions"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  disabled={isCreating}
                  maxLength={60}
                />
              </div>
              <Button type="submit" disabled={isCreating}>
                {isCreating ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Plus aria-hidden="true" />
                )}
                Add
              </Button>
            </form>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {visibleCategories.length === 0 ? (
              <li className="px-4 py-6 text-center text-sm text-muted-foreground">
                No {filterType.toLowerCase()} categories found.
              </li>
            ) : (
              visibleCategories.map((category) => (
                <li
                  key={category.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5"
                >
                  {editingId === category.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <Input
                        value={editingName}
                        onChange={(event) => setEditingName(event.target.value)}
                        className="h-8"
                        maxLength={60}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Save category name"
                        disabled={busyId === category.id}
                        onClick={() => handleRename(category.id)}
                      >
                        <Check className="h-4 w-4 text-primary" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Cancel rename"
                        onClick={() => setEditingId(null)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={
                            category.isArchived
                              ? "truncate text-sm text-muted-foreground line-through"
                              : "truncate text-sm font-medium text-foreground"
                          }
                        >
                          {category.name}
                        </span>
                        {category.isDefault && (
                          <Badge variant="outline" className="text-[10px]">
                            Default
                          </Badge>
                        )}
                        {category.isArchived && (
                          <Badge variant="secondary" className="text-[10px]">
                            Archived
                          </Badge>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Rename ${category.name}`}
                          disabled={busyId === category.id}
                          onClick={() => {
                            setEditingId(category.id);
                            setEditingName(category.name);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={
                            category.isArchived
                              ? `Restore ${category.name}`
                              : `Archive ${category.name}`
                          }
                          disabled={busyId === category.id}
                          onClick={() => handleToggleArchive(category)}
                        >
                          {busyId === category.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : category.isArchived ? (
                            <RotateCcw className="h-3.5 w-3.5" />
                          ) : (
                            <Archive className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              ))
            )}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}
