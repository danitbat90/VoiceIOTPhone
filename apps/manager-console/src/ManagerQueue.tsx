import {
  resolveMenuItemForBranch,
  subscribeBranchResources,
  subscribeMenuData,
  setMenuItemBranchSetting,
  updateBranchOperations,
  type BranchProfile,
  type Menu,
  type MenuCategory,
  type MenuItem,
  type MenuItemBranchSetting,
  type TableProfile,
  type UserProfile,
} from "@voice-iot-waiter/firebase-data";
import { useI18n } from "@voice-iot-waiter/i18n";
import { useEffect, useState } from "react";
import { getDb } from "./firebase";
import { platformLabels } from "./platformLabels";
import { ConversationsPanel } from "./ConversationsPanel";
import { FloorPanel } from "./FloorPanel";
import { KitchenBoard } from "./KitchenBoard";
import { TableEntryCard } from "./TableEntryCard";

type Tab = "floor" | "kitchen" | "conversations" | "operations" | "entry";
type Conn = "connected" | "reconnecting" | "disconnected";

interface Props {
  profile: UserProfile;
  restaurantId: string;
  branchId: string;
  initialTab?: Tab;
  onBack?: () => void;
}

export function ManagerQueue({ profile, restaurantId, branchId, initialTab, onBack }: Props) {
  const { t, locale } = useI18n();
  const he = locale === "he";
  const labels = platformLabels(locale);
  const [flash, setFlash] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab ?? "floor");
  const [connection, setConnection] = useState<Conn>("reconnecting");
  const [tables, setTables] = useState<TableProfile[]>([]);
  const [branch, setBranch] = useState<BranchProfile | null>(null);
  const [menus, setMenus] = useState<Menu[]>([]);
  const [menuCategories, setMenuCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [branchSettings, setBranchSettings] = useState<MenuItemBranchSetting[]>([]);

  useEffect(
    () => {
      setConnection("reconnecting");
      return subscribeBranchResources(
        getDb(),
        restaurantId,
        branchId,
        (data) => {
          setBranch(data.branch);
          setTables(data.tables);
          setConnection("connected");
        },
        (error) => {
          setConnection("reconnecting");
          setFlash(error.message);
        },
      );
    },
    [restaurantId, branchId],
  );

  useEffect(
    () => subscribeMenuData(
      getDb(),
      restaurantId,
      (data) => {
        setMenus(data.menus);
        setMenuCategories(data.categories);
        setMenuItems(data.items);
        setBranchSettings(data.branchSettings);
      },
      (error) => setFlash(error.message),
      branchId,
    ),
    [restaurantId, branchId],
  );

  const connectionText =
    connection === "connected"
      ? t.manager.live
      : connection === "reconnecting"
        ? t.manager.reconnecting
        : t.manager.offline;

  return (
    <div className="queue-view">
      <div className="queue-toolbar">
        {onBack && (
          <button type="button" onClick={onBack}>
            ← {labels.back}
          </button>
        )}
        <div className={`conn ${connection}`}>
          <span className="conn-dot" />
          {connectionText}
        </div>
      </div>
      {flash && (
        <div className="flash" role="status">
          {flash}
        </div>
      )}
      <nav className="tabs" aria-label={t.manager.queueViewsAria}>
        <button type="button" className={tab === "floor" ? "tab is-active" : "tab"} onClick={() => setTab("floor")}>
          {he ? "רצפה" : "Floor"}
        </button>
        <button type="button" className={tab === "kitchen" ? "tab is-active" : "tab"} onClick={() => setTab("kitchen")}>
          {he ? "מטבח" : "Kitchen"}
        </button>
        <button type="button" className={tab === "conversations" ? "tab is-active" : "tab"} onClick={() => setTab("conversations")}>
          {he ? "שיחות" : "Conversations"}
        </button>
        <button type="button" className={tab === "operations" ? "tab is-active" : "tab"} onClick={() => setTab("operations")}>
          {he ? "תפעול" : "Operations"}
        </button>
        <button type="button" className={tab === "entry" ? "tab is-active" : "tab"} onClick={() => setTab("entry")}>
          {labels.entryLinks}
        </button>
      </nav>
      {tab === "floor" ? (
        <FloorPanel restaurantId={restaurantId} branchId={branchId} role={profile.role} he={he} />
      ) : tab === "kitchen" ? (
        <KitchenBoard restaurantId={restaurantId} branchId={branchId} he={he} canCook={profile.role !== "WAITER"} />
      ) : tab === "entry" ? (
        <div className="resource-list">
          {tables.length === 0 ? (
            <div className="empty"><strong>{labels.entryEmpty}</strong></div>
          ) : tables.map((table) => (
            <TableEntryCard
              key={table.id}
              table={table}
              branchName={branch?.name ?? ""}
              profile={profile}
              labels={labels}
            />
          ))}
        </div>
      ) : tab === "conversations" ? (
        <ConversationsPanel
          restaurantId={restaurantId}
          branchId={branchId}
          tables={tables}
          locale={locale}
          profileUid={profile.uid}
        />
      ) : tab === "operations" ? (
        <div className="manager-operations">
          {!branch ? (
            <div className="empty"><strong>{he ? "טוען סניף" : "Loading branch"}</strong></div>
          ) : (
            <>
              <form
                key={`${branch.id}-${branch.orderingEnabled}-${branch.kitchenStatus}-${branch.estimatedWaitMinutes}`}
                className="operations-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  void updateBranchOperations(getDb(), branch.id, {
                    orderingEnabled: data.get("orderingEnabled") === "on",
                    kitchenStatus: String(data.get("kitchenStatus")) as BranchProfile["kitchenStatus"],
                    estimatedWaitMinutes: Number(data.get("estimatedWaitMinutes") ?? 0),
                  }).catch((error) => setFlash(error instanceof Error ? error.message : t.manager.actionFailed));
                }}
              >
                <h3>{he ? "מצב הסניף" : "Branch status"}</h3>
                <label className="checkbox-field">
                  <input name="orderingEnabled" type="checkbox" defaultChecked={branch.orderingEnabled} />
                  {he ? "קבלת הזמנות" : "Accept orders"}
                </label>
                <label className="field"><span>{he ? "מצב מטבח" : "Kitchen status"}</span>
                  <select name="kitchenStatus" defaultValue={branch.kitchenStatus}>
                    <option value="OPEN">OPEN</option>
                    <option value="BUSY">BUSY</option>
                    <option value="PAUSED">PAUSED</option>
                    <option value="CLOSED">CLOSED</option>
                  </select>
                </label>
                <label className="field"><span>{he ? "זמן המתנה נוסף" : "Extra wait"}</span>
                  <input name="estimatedWaitMinutes" type="number" min="0" defaultValue={branch.estimatedWaitMinutes} />
                </label>
                <button type="submit">{he ? "שמירה" : "Save"}</button>
              </form>

              <div className="resource-list">
                {menuItems.map((item) => {
                  const current = branchSettings.find((setting) => setting.menuItemId === item.id);
                  const effective = resolveMenuItemForBranch(
                    item,
                    branchId,
                    branchSettings,
                    { menus, categories: menuCategories },
                  );
                  const globallyAvailable = resolveMenuItemForBranch(
                    item,
                    branchId,
                    [],
                    { menus, categories: menuCategories },
                  ).available;
                  return (
                    <article className="resource-card" key={item.id}>
                      <div>
                        <h3>{item.name}</h3>
                        <p>
                          {item.price === 0
                            ? (he ? "בקשת שירות · ₪0" : "Service request · ₪0")
                            : `${effective.preparationTimeMin}–${effective.preparationTimeMax + effective.additionalDelayMinutes} min`}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!globallyAvailable}
                        onClick={() => void setMenuItemBranchSetting(getDb(), {
                          restaurantId,
                          branchId,
                          menuItemId: item.id,
                          available: !effective.available,
                          preparationTimeMin: current?.preparationTimeMin ?? item.preparationTimeMin,
                          preparationTimeMax: current?.preparationTimeMax ?? item.preparationTimeMax,
                          additionalDelayMinutes: current?.additionalDelayMinutes ?? 0,
                        }).catch((error) => setFlash(error instanceof Error ? error.message : t.manager.actionFailed))}
                      >
                        {!globallyAvailable
                          ? (he ? "חסום ברמת המסעדה/תפריט" : "Disabled globally/menu")
                          : effective.available
                            ? (he ? "סמן כחסר" : "Mark unavailable")
                            : (he ? "החזר לזמין" : "Mark available")}
                      </button>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
