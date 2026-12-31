<script>
  import { onMount, tick } from "svelte";
  import Swal from "sweetalert2";
  import { registerMailCompose } from "$lib/stores/mailCompose";
  import { mailErrorText, mailFetch } from "$lib/utils/mailApi";

  // Lives in the admin layout, so an open mail and its Undo survive tab changes and page reloads of data.
  let MailCompose = null;
  let composer;
  let account = null;
  let opening = false;

  onMount(() => registerMailCompose(open));

  async function open(prefill) {
    if (opening) return;
    opening = true;
    try {
      const current = await mailFetch("/me");
      const accounts = current?.accounts || [];
      const chosen =
        accounts.find((row) => Number(row.id) === Number(current?.id) && row.configured) ||
        accounts.find((row) => row.configured) ||
        current;
      if (!chosen?.configured) {
        Swal.fire("Mailbox not set up", "Ask master to enable your mailbox on the user form. Mail is sent from your own address.", "warning");
        return;
      }
      account = { ...chosen, accounts };
      if (!MailCompose) {
        MailCompose = (await import("$lib/components/MailCompose.svelte")).default;
        await tick();
      }
      await composer.open(prefill);
    } catch (error) {
      Swal.fire("Mail could not be opened", mailErrorText(error), "error");
    } finally {
      opening = false;
    }
  }
</script>

{#if MailCompose}
  <svelte:component this={MailCompose} bind:this={composer} {account} />
{/if}
