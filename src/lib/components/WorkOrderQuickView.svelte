<script>
  import { createEventDispatcher } from "svelte";

  /** @type {boolean} */
  export let open = false;
  /** @type {any} */
  export let workOrder = null;
  export let hidePrices = false;

  const dispatch = createEventDispatcher();

  const STATUS_COLORS = {
    Pending: { bg: "#fff3cd", color: "#856404" },
    Completed: { bg: "#dcfce7", color: "#166534" },
    Cancelled: { bg: "#fee2e2", color: "#b91c1c" },
    Dispatched: { bg: "#e0f2fe", color: "#0369a1" },
  };

  function close() {
    dispatch("close");
  }

  function onKeydown(e) {
    if (e.key === "Escape" && open) close();
  }

  function itemQty(item) {
    const qty = String(item?.quantity ?? "").trim();
    const unit = String(item?.unit ?? "").trim();
    if (!qty && !unit) return "—";
    if (!qty) return unit;
    if (!unit) return qty;
    const qtyLower = qty.toLowerCase().replace(/\s+/g, "");
    const unitLower = unit.toLowerCase().replace(/\s+/g, "");
    if (qtyLower.endsWith(unitLower)) return qty;
    return `${qty} ${unit}`;
  }

  function fmtMoney(value) {
    if (hidePrices) return "—";
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount === 0) return "—";
    return `${amount.toLocaleString("en-IN", { maximumFractionDigits: 0 })} ₹`;
  }

  $: items = Array.isArray(workOrder?.items) ? workOrder.items : [];
  $: statusStyle = STATUS_COLORS[workOrder?.status] || { bg: "#f3f4f6", color: "#4b5563" };
  $: showValue = !hidePrices && (items.some((item) => Number(item?.total) > 0) || Number(workOrder?.piTotal) > 0);
  $: piTax = Number(workOrder?.piTax || 0);
  $: piTotal = Number(workOrder?.piTotal || 0);
</script>

<svelte:window on:keydown={onKeydown} />

{#if open}
  <div
    class="woq-backdrop"
    on:click={close}
    on:keydown={(e) => e.key === "Escape" && close()}
    role="button"
    tabindex="-1"
  ></div>
  <div class="woq-modal" role="dialog" aria-modal="true" aria-labelledby="woq-title">
    <div class="woq-header">
      <div>
        <div class="woq-eyebrow">Work Order Quick View</div>
        <h5 class="woq-title" id="woq-title">{workOrder?.workOrderNo || "Work Order"}</h5>
        {#if workOrder?.orderPId || workOrder?.orderTitle}
          <div class="woq-sub">
            {#if workOrder?.orderPId}#{workOrder.orderPId}{/if}
            {#if workOrder?.orderTitle} · {workOrder.orderTitle}{/if}
          </div>
        {/if}
      </div>
      <button type="button" class="btn-close" on:click={close} aria-label="Close"></button>
    </div>

    <div class="woq-body">
      <div class="woq-meta">
        {#if workOrder?.status}
          <span class="woq-status" style="background:{statusStyle.bg};color:{statusStyle.color}">
            {workOrder.status}
          </span>
        {/if}
        {#if workOrder?.qtyLabel}
          <span class="woq-qty">{workOrder.qtyLabel}</span>
        {/if}
        {#if workOrder?.amount && !hidePrices}
          <span class="woq-amount">{workOrder.amount}</span>
        {/if}
      </div>

      {#if items.length}
        <table class="table table-sm table-bordered mb-0 woq-table">
          <thead>
            <tr>
              <th class="woq-sn">Sr.</th>
              <th>Item</th>
              <th class="text-end">Qty</th>
              {#if showValue}<th class="text-end">Value</th>{/if}
            </tr>
          </thead>
          <tbody>
            {#each items as item, index}
              <tr>
                <td class="woq-sn">{index + 1}</td>
                <td>{item?.item || "—"}</td>
                <td class="text-end woq-item-qty">{itemQty(item)}</td>
                {#if showValue}<td class="text-end woq-item-value">{hidePrices ? "—" : fmtMoney(item?.total)}</td>{/if}
              </tr>
            {/each}
            {#if showValue && piTax > 0}
              <tr>
                <td class="woq-sn"></td>
                <td>GST</td>
                <td></td>
                <td class="text-end woq-item-value">{hidePrices ? "—" : fmtMoney(piTax)}</td>
              </tr>
            {/if}
          </tbody>
          {#if showValue && piTotal > 0}
            <tfoot>
              <tr>
                <td class="woq-sn"></td>
                <td colspan="2" class="woq-total-label">Total Value</td>
                <td class="text-end woq-total-value">{hidePrices ? "—" : fmtMoney(piTotal)}</td>
              </tr>
            </tfoot>
          {/if}
        </table>
      {:else}
        <p class="text-muted mb-0">No items on this work order.</p>
      {/if}
    </div>

    <div class="woq-footer">
      {#if workOrder?.id}
        <a href="/admin/workorder/{workOrder.id}" class="btn btn-sm btn-primary">
          Open Full Work Order
        </a>
      {/if}
      <button type="button" class="btn btn-sm btn-outline-secondary" on:click={close}>Close</button>
    </div>
  </div>
{/if}

<style>
  .woq-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1040;
    background: rgba(15, 23, 42, 0.35);
  }
  .woq-modal {
    position: fixed;
    z-index: 1050;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(640px, calc(100vw - 24px));
    max-height: calc(100vh - 32px);
    background: #fff;
    border-radius: 10px;
    box-shadow: 0 18px 50px rgba(15, 23, 42, 0.22);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .woq-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    padding: 14px 16px 10px;
    border-bottom: 1px solid #e9ecef;
  }
  .woq-eyebrow {
    font-size: 11px;
    color: #868e96;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .woq-title {
    margin: 2px 0 0;
    font-size: 16px;
    font-weight: 700;
  }
  .woq-sub {
    margin-top: 2px;
    font-size: 12px;
    color: #6c757d;
  }
  .woq-body {
    padding: 14px 16px;
    overflow: auto;
  }
  .woq-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
  }
  .woq-status {
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    padding: 2px 8px;
    font-size: 11px;
    font-weight: 650;
  }
  .woq-qty {
    display: inline-block;
    font-size: 14px;
    font-weight: 700;
    color: #111827;
    background: #fff7ed;
    border-radius: 4px;
    padding: 1px 6px;
  }
  .woq-amount {
    font-size: 13px;
    font-weight: 650;
    color: #9a3412;
  }
  .woq-table th,
  .woq-table td {
    font-size: 12px;
    vertical-align: middle;
  }
  .woq-sn {
    width: 44px;
    text-align: center;
    color: #868e96;
  }
  .woq-item-qty,
  .woq-item-value {
    font-weight: 700;
    white-space: nowrap;
  }
  .woq-total-label,
  .woq-total-value {
    font-weight: 750;
    background: #fff7ed;
  }
  .woq-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 16px 14px;
    border-top: 1px solid #e9ecef;
  }
</style>
