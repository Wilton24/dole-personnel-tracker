import { useEffect, useState, FormEvent, ChangeEvent, KeyboardEvent } from "react";
import api from "../api";
import { Personnel, Role } from "../types";
import { StatusBadge } from "../components/StatusBadge";

const emptyForm = {
  first_name: "",
  middle_initial: "",
  last_name: "",
  extension: "",
  role_id: "",
  contact_number: "",
  email: "",
  control_number: "",
  certificate_number: "",
  date_of_training: "",
  training_valid_until: "",
  notes: "",
};
type FormState = typeof emptyForm;

type TextEditableField =
  | "contact_number"
  | "control_number"
  | "certificate_number"
  | "date_of_training";

interface EditingNameState {
  id: number;
  first_name: string;
  middle_initial: string;
  last_name: string;
  extension: string;
}

interface EditingFieldState {
  id: number;
  field: TextEditableField;
  value: string;
}

const blankToNull = (v: string) => (v.trim() === "" ? null : v.trim());

function errorMessage(err: any, fallback: string): string {
  const detail = err?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d: any) => d.msg).join("; ");
  return fallback;
}

function splitFullName(p: Personnel) {
  const anyP = p as any;
  if (anyP.first_name !== undefined || anyP.last_name !== undefined) {
    return {
      first_name: anyP.first_name ?? "",
      middle_initial: anyP.middle_initial ?? "",
      last_name: anyP.last_name ?? "",
      extension: anyP.extension ?? "",
    };
  }
  const parts = (p.full_name || "").trim().split(/\s+/);
  return {
    first_name: parts[0] ?? "",
    middle_initial: "",
    last_name: parts.slice(1).join(" "),
    extension: "",
  };
}

export default function PersonnelPage() {
  const [personnel, setPersonnel] = useState<Personnel[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editingName, setEditingName] = useState<EditingNameState | null>(null);
  const [editingRoleId, setEditingRoleId] = useState<number | null>(null);
  const [editingField, setEditingField] = useState<EditingFieldState | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const loadPersonnel = async () => {
    const res = await api.get("/personnel/", {
      params: { search: search || undefined, include_inactive: showInactive },
    });
    setPersonnel(res.data);
  };

  useEffect(() => {
    api.get("/roles/").then((res) => {
      setRoles(res.data);
      if (res.data.length) setForm((f) => ({ ...f, role_id: String(res.data[0].id) }));
    });
  }, []);

  useEffect(() => {
    loadPersonnel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, showInactive]);

  const set =
    (key: keyof FormState) =>
      (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value }));

  const updateRow = async (id: number, payload: Record<string, any>, cellKey: string) => {
    const previous = personnel;
    setError(null);
    setSavingKey(cellKey);

    setPersonnel((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextRole =
          payload.role_id !== undefined
            ? roles.find((r) => r.id === Number(payload.role_id)) ?? item.role
            : item.role;
        const nextFirst = payload.first_name ?? (item as any).first_name;
        const nextMI = payload.middle_initial ?? (item as any).middle_initial;
        const nextLast = payload.last_name ?? (item as any).last_name;
        const nextExt = payload.extension ?? (item as any).extension;
        const computedName =
          nextFirst || nextLast
            ? [
              nextFirst,
              nextMI ? `${nextMI}.` : "",
              nextLast,
              nextExt,
            ]
              .filter(Boolean)
              .join(" ")
            : item.full_name;

        return {
          ...item,
          ...payload,
          role: nextRole,
          full_name: computedName,
        };
      })
    );

    try {
      const res = await api.put(`/personnel/${id}`, payload);
      if (res?.data && typeof res.data === "object") {
        setPersonnel((prev) =>
          prev.map((item) => (item.id === id ? { ...item, ...res.data } : item))
        );
      } else {
        await loadPersonnel();
      }
    } catch (err: any) {
      setPersonnel(previous);
      setError(errorMessage(err, "Failed to update personnel"));
    } finally {
      setSavingKey(null);
    }
  };

  const startEditingName = (p: Personnel) => {
    if (!p.is_active) return;
    setEditingRoleId(null);
    setEditingField(null);
    setEditingName({ id: p.id, ...splitFullName(p) });
  };

  const commitNameEdit = async (p: Personnel) => {
    if (!editingName || editingName.id !== p.id) return;
    const current = editingName;
    setEditingName(null);

    const first = current.first_name.trim();
    const last = current.last_name.trim();
    if (!first || !last) {
      setError("First name and last name are required.");
      return;
    }

    const orig = splitFullName(p);
    const mi = blankToNull(current.middle_initial);
    const ext = blankToNull(current.extension);
    const changed =
      first !== orig.first_name ||
      (mi ?? "") !== orig.middle_initial ||
      last !== orig.last_name ||
      (ext ?? "") !== orig.extension;

    if (!changed) return;

    await updateRow(
      p.id,
      {
        first_name: first,
        middle_initial: mi,
        last_name: last,
        extension: ext,
      },
      `name-${p.id}`
    );
  };

  const handleNameKeyDown = (e: KeyboardEvent<HTMLInputElement>, p: Personnel) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitNameEdit(p);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setEditingName(null);
    }
  };

  const handleRoleChange = async (p: Personnel, nextRoleIdStr: string) => {
    setEditingRoleId(null);
    const nextRoleId = Number(nextRoleIdStr);
    if (!nextRoleId || nextRoleId === p.role.id) return;
    await updateRow(p.id, { role_id: nextRoleId }, `role-${p.id}`);
  };

  const startEditingField = (p: Personnel, field: TextEditableField) => {
    if (!p.is_active) return;
    setEditingName(null);
    setEditingRoleId(null);
    setEditingField({
      id: p.id,
      field,
      value: (p[field] as string | null | undefined) ?? "",
    });
  };

  const commitFieldEdit = async (p: Personnel) => {
    if (!editingField || editingField.id !== p.id) return;
    const current = editingField;
    setEditingField(null);

    const nextVal = blankToNull(current.value);
    const prevVal = (p[current.field] as string | null | undefined) ?? null;
    if (nextVal === prevVal) return;

    await updateRow(p.id, { [current.field]: nextVal }, `${current.field}-${p.id}`);
  };

  const handleFieldKeyDown = (e: KeyboardEvent<HTMLInputElement>, p: Personnel) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitFieldEdit(p);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setEditingField(null);
    }
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post("/personnel/", {
        first_name: form.first_name.trim(),
        middle_initial: blankToNull(form.middle_initial),
        last_name: form.last_name.trim(),
        extension: blankToNull(form.extension),
        role_id: Number(form.role_id),
        contact_number: blankToNull(form.contact_number),
        email: blankToNull(form.email),
        control_number: blankToNull(form.control_number),
        certificate_number: blankToNull(form.certificate_number),
        date_of_training: blankToNull(form.date_of_training),
        training_valid_until: blankToNull(form.training_valid_until),
        notes: blankToNull(form.notes),
      });
      setForm({ ...emptyForm, role_id: form.role_id });
      loadPersonnel();
    } catch (err: any) {
      setError(errorMessage(err, "Failed to add personnel"));
    }
  };

  const toggleActive = async (p: Personnel) => {
    await updateRow(p.id, { is_active: !p.is_active }, `active-${p.id}`);
  };

  return (
    <div className="container wide">
      <h2>Personnel</h2>

      <div className="card">
        <h3>Add personnel</h3>
        <form className="form-grid" onSubmit={handleAdd}>
          <div className="field s2">
            <label>First name *</label>
            <input value={form.first_name} onChange={set("first_name")} required />
          </div>
          <div className="field s1">
            <label>M.I.</label>
            <input value={form.middle_initial} onChange={set("middle_initial")} maxLength={2} />
          </div>
          <div className="field s2">
            <label>Last name *</label>
            <input value={form.last_name} onChange={set("last_name")} required />
          </div>
          <div className="field s1">
            <label>Extension</label>
            <input
              value={form.extension}
              onChange={set("extension")}
              placeholder="Jr., III"
            />
          </div>

          <div className="field s2">
            <label>Role *</label>
            <select value={form.role_id} onChange={set("role_id")} required>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <div className="field s2">
            <label>Contact number</label>
            <input value={form.contact_number} onChange={set("contact_number")} />
          </div>
          <div className="field s2">
            <label>Email</label>
            <input type="email" value={form.email} onChange={set("email")} />
          </div>

          <div className="field s2">
            <label>Control number</label>
            <input value={form.control_number} onChange={set("control_number")} />
          </div>
          <div className="field s2">
            <label>Certificate number</label>
            <input value={form.certificate_number} onChange={set("certificate_number")} />
          </div>
          <div className="field s2">
            <label>Date of training</label>
            <input type="date" value={form.date_of_training} onChange={set("date_of_training")} />
          </div>

          <div className="field s2">
            <label>Training valid until</label>
            <input
              type="date"
              value={form.training_valid_until}
              onChange={set("training_valid_until")}
            />
          </div>
          <div className="field s6">
            <label>Notes</label>
            <textarea rows={2} value={form.notes} onChange={set("notes")} />
          </div>

          <div className="s6">
            {error && <div className="error" style={{ marginBottom: 8 }}>{error}</div>}
            <button className="primary" type="submit">Add personnel</button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="toolbar">
          <input
            placeholder="Search name, control no., certificate no."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 400 }}>
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            Show inactive
          </label>
        </div>

        {error && (
          <div className="error" style={{ marginBottom: 10 }}>
            {error}
          </div>
        )}

        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Control / Cert. no.</th>
              <th>Training</th>
              <th>Availability</th>
              <th>Projects</th>
              <th>Edit</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {personnel.map((p) => {
              const isEditingThisName = editingName?.id === p.id;
              const isEditingThisRole = editingRoleId === p.id;
              const isEditingControl =
                editingField?.id === p.id && editingField.field === "control_number";
              const isEditingCert =
                editingField?.id === p.id && editingField.field === "certificate_number";
              const isEditingTrainingDate =
                editingField?.id === p.id && editingField.field === "date_of_training";
              const isEditingContact =
                editingField?.id === p.id && editingField.field === "contact_number";

              return (
                <tr key={p.id} style={p.is_active ? undefined : { opacity: 0.55 }}>
                  <td
                    onDoubleClick={() => startEditingName(p)}
                    title={p.is_active ? "Double-click to edit name" : undefined}
                    style={{ cursor: p.is_active ? "pointer" : "default" }}
                  >
                    {isEditingThisName ? (
                      <div
                        style={{ display: "flex", flexWrap: "wrap", gap: 4 }}
                        onBlur={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            commitNameEdit(p);
                          }
                        }}
                      >
                        <input
                          autoFocus
                          placeholder="First *"
                          value={editingName.first_name}
                          onChange={(e) =>
                            setEditingName((prev) =>
                              prev ? { ...prev, first_name: e.target.value } : null
                            )
                          }
                          onKeyDown={(e) => handleNameKeyDown(e, p)}
                          style={{ width: 95 }}
                        />
                        <input
                          placeholder="M.I."
                          maxLength={2}
                          value={editingName.middle_initial}
                          onChange={(e) =>
                            setEditingName((prev) =>
                              prev ? { ...prev, middle_initial: e.target.value } : null
                            )
                          }
                          onKeyDown={(e) => handleNameKeyDown(e, p)}
                          style={{ width: 42 }}
                        />
                        <input
                          placeholder="Last *"
                          value={editingName.last_name}
                          onChange={(e) =>
                            setEditingName((prev) =>
                              prev ? { ...prev, last_name: e.target.value } : null
                            )
                          }
                          onKeyDown={(e) => handleNameKeyDown(e, p)}
                          style={{ width: 105 }}
                        />
                        <input
                          placeholder="Ext."
                          value={editingName.extension}
                          onChange={(e) =>
                            setEditingName((prev) =>
                              prev ? { ...prev, extension: e.target.value } : null
                            )
                          }
                          onKeyDown={(e) => handleNameKeyDown(e, p)}
                          style={{ width: 52 }}
                        />
                      </div>
                    ) : (
                      <>
                        <div>
                          {p.full_name}
                          {savingKey === `name-${p.id}` && (
                            <span className="muted" style={{ marginLeft: 6 }}>
                              Saving...
                            </span>
                          )}
                        </div>
                        {isEditingContact ? (
                          <input
                            autoFocus
                            placeholder="Contact number"
                            value={editingField.value}
                            onChange={(e) =>
                              setEditingField((prev) =>
                                prev ? { ...prev, value: e.target.value } : null
                              )
                            }
                            onBlur={() => commitFieldEdit(p)}
                            onKeyDown={(e) => handleFieldKeyDown(e, p)}
                            style={{ marginTop: 4, width: 140 }}
                          />
                        ) : (
                          p.contact_number && (
                            <div
                              className="muted"
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                startEditingField(p, "contact_number");
                              }}
                              title={p.is_active ? "Double-click to edit contact" : undefined}
                            >
                              {p.contact_number}
                            </div>
                          )
                        )}
                      </>
                    )}
                  </td>

                  <td
                    onClick={() => {
                      if (!p.is_active || isEditingThisRole) return;
                      setEditingName(null);
                      setEditingField(null);
                      setEditingRoleId(p.id);
                    }}
                    title={p.is_active ? "Click to change role" : undefined}
                    style={{ cursor: p.is_active ? "pointer" : "default" }}
                  >
                    {isEditingThisRole ? (
                      <select
                        autoFocus
                        value={p.role.id}
                        onChange={(e) => handleRoleChange(p, e.target.value)}
                        onBlur={() => setEditingRoleId(null)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setEditingRoleId(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <span>
                          {p.role.name}
                          {savingKey === `role-${p.id}` && (
                            <span className="muted" style={{ marginLeft: 6 }}>
                              Saving...
                            </span>
                          )}
                        </span>
                        {p.is_active && (
                          <span className="muted" aria-hidden="true">
                            ▾
                          </span>
                        )}
                      </div>
                    )}
                  </td>

                  <td>
                    {isEditingControl ? (
                      <input
                        autoFocus
                        placeholder="Control number"
                        value={editingField.value}
                        onChange={(e) =>
                          setEditingField((prev) =>
                            prev ? { ...prev, value: e.target.value } : null
                          )
                        }
                        onBlur={() => commitFieldEdit(p)}
                        onKeyDown={(e) => handleFieldKeyDown(e, p)}
                        style={{ width: 130 }}
                      />
                    ) : (
                      <div
                        onDoubleClick={() => startEditingField(p, "control_number")}
                        title={p.is_active ? "Double-click to edit control no." : undefined}
                        style={{ cursor: p.is_active ? "pointer" : "default" }}
                      >
                        {p.control_number || "—"}
                        {savingKey === `control_number-${p.id}` && (
                          <span className="muted" style={{ marginLeft: 6 }}>
                            Saving...
                          </span>
                        )}
                      </div>
                    )}

                    {isEditingCert ? (
                      <input
                        autoFocus
                        placeholder="Certificate number"
                        value={editingField.value}
                        onChange={(e) =>
                          setEditingField((prev) =>
                            prev ? { ...prev, value: e.target.value } : null
                          )
                        }
                        onBlur={() => commitFieldEdit(p)}
                        onKeyDown={(e) => handleFieldKeyDown(e, p)}
                        style={{ marginTop: 4, width: 130 }}
                      />
                    ) : (
                      <div
                        className="muted"
                        onDoubleClick={() => startEditingField(p, "certificate_number")}
                        title={p.is_active ? "Double-click to edit certificate no." : undefined}
                        style={{ cursor: p.is_active ? "pointer" : "default" }}
                      >
                        {p.certificate_number || "—"}
                        {savingKey === `certificate_number-${p.id}` && (
                          <span style={{ marginLeft: 6 }}>Saving...</span>
                        )}
                      </div>
                    )}
                  </td>

                  <td>
                    {isEditingTrainingDate ? (
                      <input
                        type="date"
                        autoFocus
                        value={editingField.value}
                        onChange={(e) =>
                          setEditingField((prev) =>
                            prev ? { ...prev, value: e.target.value } : null
                          )
                        }
                        onBlur={() => commitFieldEdit(p)}
                        onKeyDown={(e) => handleFieldKeyDown(e, p)}
                      />
                    ) : (
                      <div
                        onDoubleClick={() => startEditingField(p, "date_of_training")}
                        title={p.is_active ? "Double-click to edit training date" : undefined}
                        style={{ cursor: p.is_active ? "pointer" : "default" }}
                      >
                        {p.date_of_training || "—"}
                        {savingKey === `date_of_training-${p.id}` && (
                          <span className="muted" style={{ marginLeft: 6 }}>
                            Saving...
                          </span>
                        )}
                      </div>
                    )}
                    {p.training_valid_until && (
                      <div className="muted">valid until {p.training_valid_until}</div>
                    )}
                  </td>

                  <td><StatusBadge status={p.availability_status} /></td>

                  <td>
                    {p.projects.length === 0 && <span className="muted">None yet</span>}
                    {p.projects.map((proj) => (
                      <div className="project-chip" key={proj.assignment_id}>
                        <span>{proj.project_name}</span>
                        <StatusBadge status={proj.project_status} />
                      </div>
                    ))}
                  </td>

                  <td>
                    <button
                      type="button"
                      disabled={!p.is_active}
                      onClick={() => startEditingName(p)}
                    >
                      Edit
                    </button>
                  </td>

                  <td>
                    <button type="button" onClick={() => toggleActive(p)}>
                      {p.is_active ? "Deactivate" : "Reactivate"}
                    </button>
                  </td>
                </tr>
              );
            })}
            {personnel.length === 0 && (
              <tr>
                <td colSpan={8} className="hint">No personnel found.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}