<script>
  export let tabs = [];
  export let activeTab = "profile";
</script>

<ul class="nav nav-tabs nav-bordered mb-3 user-form-tabs" role="tablist">
  {#each tabs as tab}
    <li class="nav-item" role="presentation">
      <button
        type="button"
        class="nav-link border-3"
        class:active={activeTab === tab.id}
        on:click={() => (activeTab = tab.id)}
        aria-selected={activeTab === tab.id}
        role="tab"
      >
        <i class="ti {tab.icon} me-1"></i>{tab.label}
      </button>
    </li>
  {/each}
</ul>

<style>
  .user-form-tabs {
    flex-wrap: wrap;
    gap: 0;
  }
  .user-form-tabs .nav-link {
    background: transparent;
    border: 0;
    cursor: pointer;
    color: #6c757d;
    font-weight: 600;
    font-size: 13px;
    padding: 10px 14px;
  }
  .user-form-tabs .nav-link.active {
    color: #3b5bdb;
  }
</style>
