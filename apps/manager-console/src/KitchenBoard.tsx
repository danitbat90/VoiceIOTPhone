import { collection, onSnapshot, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState } from "react";
import { getDb, getFirebaseFunctions } from "./firebase";
import { useRestaurantThemeSource } from "./useRestaurantTheme";

interface Station { id: string; name: string; status: "ACTIVE" | "PAUSED" }
interface Task {
  id: string;
  nameSnapshot?: string;
  quantity?: number;
  notes?: string;
  status?: string;
  tableLabel?: string;
  orderId?: string;
  createdAt?: { seconds?: number };
}

export function KitchenBoard({ restaurantId, branchId, he, canCook }: { restaurantId: string; branchId: string; he: boolean; canCook: boolean }) {
  useRestaurantThemeSource(restaurantId);
  const [stations, setStations] = useState<Station[]>([]);
  const [stationId, setStationId] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const callable = httpsCallable<{ restaurantId: string; branchId: string }, { stations: Station[] }>(getFirebaseFunctions(), "listKitchenStations");
    void callable({ restaurantId, branchId }).then((result) => {
      setStations(result.data.stations);
      setStationId((current) => current || result.data.stations[0]?.id || "");
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Kitchen unavailable"));
  }, [restaurantId, branchId]);

  useEffect(() => {
    if (!stationId) return;
    return onSnapshot(query(
      collection(getDb(), "preparationTasks"),
      where("restaurantId", "==", restaurantId),
      where("branchId", "==", branchId),
      where("preparationStationId", "==", stationId),
    ), (snap) => {
      setTasks(snap.docs
        .map((entry) => ({ id: entry.id, ...(entry.data() as Omit<Task, "id">) }))
        .filter((task) => task.status !== "SERVED" && task.status !== "CANCELLED" && task.status !== "HELD"));
    }, (cause) => setError(cause.message));
  }, [restaurantId, branchId, stationId]);

  async function move(taskId: string, status: string) {
    setError(null);
    try {
      await httpsCallable(getFirebaseFunctions(), "advancePreparationTask")({ taskId, status });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Update failed");
    }
  }

  return (
    <section className="resource-section">
      <h2>{he ? "מטבח" : "Kitchen"}</h2>
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <div className="device-actions">
        {stations.map((station) => (
          <button key={station.id} type="button" className={station.id === stationId ? "secondary-action is-active" : "secondary-action"} onClick={() => setStationId(station.id)}>
            {station.name}{station.status === "PAUSED" ? (he ? " (מושהית)" : " (paused)") : ""}
          </button>
        ))}
      </div>
      <div className="resource-list">
        {tasks.length === 0 ? <div className="empty"><strong>{he ? "אין מנות בתחנה" : "No dishes at this station"}</strong></div> : tasks.map((task) => {
          const elapsed = task.createdAt?.seconds ? Math.max(0, Math.floor(Date.now() / 1000 - task.createdAt.seconds)) : 0;
          return (
            <article key={task.id} className="resource-row">
              <strong>{task.quantity} × {task.nameSnapshot}</strong>
              <span>{he ? "שולחן" : "Table"} {task.tableLabel} · {task.orderId} · {task.status} · {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</span>
              {task.notes ? <span>{task.notes}</span> : null}
              {canCook && task.status === "PENDING" ? <button type="button" onClick={() => void move(task.id, "IN_PROGRESS")}>{he ? "בהכנה" : "Start"}</button> : null}
              {canCook && task.status === "IN_PROGRESS" ? <button type="button" onClick={() => void move(task.id, "READY")}>{he ? "מוכן" : "Ready"}</button> : null}
              {canCook ? <button type="button" onClick={() => void move(task.id, "CANCELLED")}>{he ? "ביטול" : "Cancel"}</button> : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
