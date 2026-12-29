"use client";
import { useState } from "react";
import { Plus, Search, ImagePlus } from "lucide-react";
import type { Collection, Product } from "./catalog";
import { api, message } from "./client";

export function CollectionManager({
  collections,
  products,
  onChange,
}: {
  collections: Collection[];
  products: Product[];
  onChange: (data: Collection[]) => void;
}) {
  const [editing, setEditing] = useState<Collection | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [uploading, setUploading] = useState(false);
  function start(c: Collection) {
    setEditing(c);
    setQuery("");
    setStatus("");
  }
  async function save(c: Collection) {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      onChange(await api("admin/collections", c));
      setEditing(null);
      setStatus("Collection saved.");
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File) {
    if (!editing || uploading) return;
    setUploading(true);
    setStatus("");
    try {
      if (file.size > 4 * 1024 * 1024)
        throw Error("Choose an image up to 4 MB.");
      const response = await fetch("/api/admin/upload", {
        method: "POST",
        body: file,
      });
      const result = (await response.json()) as {
        path: string;
        error?: string;
      };
      if (!response.ok || !result.path)
        throw Error(result.error || "Image upload failed.");
      setEditing((prev) => (prev ? { ...prev, image: result.path } : null));
    } catch (e) {
      setStatus(message(e));
    } finally {
      setUploading(false);
    }
  }
  return (
    <div className="collection-manager">
      <div className="spread">
        <div>
          <h3>Curated collections</h3>
          <p className="muted">
            Create shopping edits and assign any products. Base categories stay
            unchanged.
          </p>
        </div>
        {!editing && (
          <button
            className="primary"
            onClick={() =>
              start({
                id: crypto.randomUUID(),
                title: "",
                description: "",
                image: "",
                productIds: [],
                active: true,
                revision: 0,
              })
            }
          >
            <Plus size={18} /> New collection
          </button>
        )}
      </div>
      {status && (
        <p className="hint" role="status">
          {status}
        </p>
      )}
      {editing ? (
        <form
          className="editor collection-editor"
          onSubmit={(e) => {
            e.preventDefault();
            void save(editing);
          }}
        >
          <label>
            Collection title
            <input
              maxLength={80}
              value={editing.title}
              onChange={(e) =>
                setEditing({ ...editing, title: e.target.value })
              }
              required
            />
          </label>
          <label>
            Description
            <textarea
              maxLength={400}
              value={editing.description}
              onChange={(e) =>
                setEditing({ ...editing, description: e.target.value })
              }
              required
            />
          </label>
          <label>
            Cover image URL
            <input
              maxLength={1024}
              value={editing.image}
              onChange={(e) =>
                setEditing({ ...editing, image: e.target.value })
              }
              required
              placeholder="HTTPS URL or uploaded image"
            />
          </label>
          <label className="cover-upload">
            <ImagePlus size={19} /> Upload cover (max. 4 MB)
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={(e) => {
                if (e.target.files?.[0]) void upload(e.target.files[0]);
                e.target.value = "";
              }}
            />
          </label>
          {editing.image && (
            <img
              className="collection-thumb"
              src={editing.image}
              alt="Collection cover preview"
            />
          )}
          <div className="spread">
            <h3>Assign products</h3>
            <span>{editing.productIds.length} selected</span>
          </div>
          <label className="collection-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Find products to assign"
              placeholder="Search products"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="assign-products">
            {products
              .filter((p) =>
                (p.name + " " + p.category)
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={editing.productIds.includes(p.id)}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        productIds: e.target.checked
                          ? [...editing.productIds, p.id]
                          : editing.productIds.filter((x) => x !== p.id),
                      })
                    }
                  />
                  <img src={p.image} alt="" />
                  <span>
                    {p.name}
                    <small>
                      {p.category} · {p.active ? "Visible" : "Hidden product"}
                    </small>
                  </span>
                  <button
                    type="button"
                    className="under"
                    onClick={() => setEditing({ ...editing, image: p.image })}
                  >
                    Use cover
                  </button>
                </label>
              ))}
          </div>
          <label>
            <input
              type="checkbox"
              checked={editing.active}
              onChange={(e) =>
                setEditing({ ...editing, active: e.target.checked })
              }
            />{" "}
            Visible in store
          </label>
          <div className="spread">
            <button className="primary" disabled={busy || uploading}>
              Save collection
            </button>
            <button type="button" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : collections.length ? (
        <div className="collection-list">
          {collections.map((c) => (
            <article key={c.id}>
              <img src={c.image} alt="" />
              <div>
                <strong>{c.title}</strong>
                <p>{c.description}</p>
                <small>
                  {c.productIds.length} assigned ·{" "}
                  {c.active ? "Visible" : "Hidden"}
                </small>
              </div>
              <div>
                <button className="under" onClick={() => start(c)}>
                  Edit
                </button>
                <button
                  disabled={busy}
                  className="under"
                  onClick={() => void save({ ...c, active: !c.active })}
                >
                  {c.active ? "Hide collection" : "Publish collection"}
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="hint">
          No collections yet. Create your first shopping edit.
        </p>
      )}
    </div>
  );
}
