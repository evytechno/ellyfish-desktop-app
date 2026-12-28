<script>
  import { WEEKDAYS, istToday } from "$lib/utils/loginSchedule";

  export let days = [];
  export let exceptions = [];
  export let disabled = false;
  export let showExceptions = true;
  export let showDays = true;
  export let hint = "Allows login on a specific date and time, even outside the allowed days or login window.";
  export let error = "";

  function toggleDay(day) {
    if (disabled) return;
    days = days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b);
  }

  function addException() {
    exceptions = [...exceptions, { date: istToday(), startTime: "", endTime: "" }];
  }

  function removeException(index) {
    exceptions = exceptions.filter((_, i) => i !== index);
  }
</script>

<div class="login-schedule">
  {#if showDays}
    <span class="form-label d-block">Allowed Login Days</span>
    <div class="d-flex flex-wrap gap-2">
      {#each WEEKDAYS as day}
        <button
          type="button"
          class="day-chip"
          class:selected={days.includes(day.value)}
          aria-pressed={days.includes(day.value)}
          {disabled}
          on:click={() => toggleDay(day.value)}
        >
          {day.label}
        </button>
      {/each}
    </div>
    <small class="text-muted d-block mt-1">
      Login is allowed on these days during the login window. Select Sun to allow this user on Sundays.
    </small>
  {/if}

  {#if showExceptions}
    <div class="d-flex align-items-center justify-content-between mb-1" class:mt-3={showDays}>
      <span class="form-label mb-0">Extra Login Date &amp; Time</span>
      {#if !disabled}
        <button type="button" class="btn btn-sm btn-outline-primary" on:click={addException}>
          <i class="ti ti-plus me-1"></i>Add Slot
        </button>
      {/if}
    </div>
    <small class="text-muted d-block mb-2">{hint}</small>

    {#each exceptions as slot, index}
      <div class="slot-row">
        <input type="date" class="form-control" aria-label="Extra login date" min={istToday()} bind:value={slot.date} {disabled} />
        <input type="time" class="form-control" aria-label="Extra login start time" bind:value={slot.startTime} {disabled} />
        <input type="time" class="form-control" aria-label="Extra login end time" bind:value={slot.endTime} {disabled} />
        {#if !disabled}
          <button type="button" class="btn btn-sm btn-outline-danger" aria-label="Remove slot" on:click={() => removeException(index)}>
            <i class="ti ti-trash"></i>
          </button>
        {/if}
      </div>
    {/each}
  {/if}

  {#if error}
    <div class="text-danger mt-2 text-xs">{error}</div>
  {/if}
</div>

<style>
  .day-chip {
    min-width: 52px;
    padding: 5px 10px;
    border-radius: 20px;
    border: 1px solid #ced4da;
    background: #fff;
    color: #333;
    font-size: 13px;
    cursor: pointer;
  }
  .day-chip.selected {
    background: #3b5bdb;
    border-color: #3b5bdb;
    color: #fff;
  }
  .day-chip:disabled {
    cursor: not-allowed;
    opacity: 0.7;
  }
  .slot-row {
    display: grid;
    grid-template-columns: minmax(140px, 1.3fr) minmax(110px, 1fr) minmax(110px, 1fr) auto;
    gap: 8px;
    align-items: center;
    margin-bottom: 8px;
    max-width: 640px;
  }
</style>
