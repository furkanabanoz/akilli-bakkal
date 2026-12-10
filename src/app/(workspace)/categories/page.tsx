import { createCategory, deleteCategory, updateCategory } from "./actions";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    created?: string | string[];
    updated?: string | string[];
    deleted?: string | string[];
    error?: string | string[];
  }>;
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function CategoriesPage({ searchParams }: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/categories");
  const [params, categories] = await Promise.all([
    searchParams,
    prisma.category.findMany({
      where: { storeId: user.storeId },
      select: {
        id: true,
        name: true,
        _count: { select: { products: true } },
      },
      orderBy: { name: "asc" },
    }),
  ]);
  const error = firstParam(params.error);
  const notice = firstParam(params.created)
    ? "Kategori oluşturuldu."
    : firstParam(params.updated)
      ? "Kategori güncellendi."
      : firstParam(params.deleted)
        ? "Boş kategori silindi."
        : "";

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-8">
        <p className="text-sm font-semibold text-emerald-700">Ürün yönetimi</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-gray-950">
          Kategoriler
        </h1>
        <p className="mt-2 text-sm text-gray-600">
          Kategoriler yalnızca bu mağazada kullanılabilir.
        </p>
      </header>

      {notice && (
        <p
          role="status"
          className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error === "duplicate"
            ? "Bu isimde bir kategori zaten var."
            : error === "validation"
              ? "Kategori adı 2-80 karakter arasında olmalıdır."
              : error === "inuse"
                ? "Ürüne bağlı kategoriler silinemez."
                : "Kategori bulunamadı veya işlem tamamlanamadı."}
        </p>
      )}

      <section className="mb-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-gray-900">Kategori ekle</h2>
        <form action={createCategory} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <label htmlFor="new-category-name" className="sr-only">
            Kategori adı
          </label>
          <input
            id="new-category-name"
            name="name"
            required
            minLength={2}
            maxLength={80}
            placeholder="Örn. İçecekler"
            className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            Ekle
          </button>
        </form>
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4">
          <h2 className="font-semibold text-gray-900">Mağaza kategorileri</h2>
        </div>
        {categories.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-gray-500">
            Henüz kategori eklenmemiş.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {categories.map((category) => (
              <li
                key={category.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center"
              >
                <form
                  action={updateCategory}
                  className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row"
                >
                  <input
                    type="hidden"
                    name="categoryId"
                    value={category.id}
                  />
                  <label htmlFor={`category-${category.id}`} className="sr-only">
                    Kategori adı
                  </label>
                  <input
                    id={`category-${category.id}`}
                    name="name"
                    required
                    minLength={2}
                    maxLength={80}
                    defaultValue={category.name}
                    className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                  <span className="self-center text-xs text-gray-500">
                    {category._count.products} ürün
                  </span>
                  <button
                    type="submit"
                    className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    Kaydet
                  </button>
                </form>
                {category._count.products === 0 && (
                  <form action={deleteCategory}>
                    <input
                      type="hidden"
                      name="categoryId"
                      value={category.id}
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
                    >
                      Sil
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
