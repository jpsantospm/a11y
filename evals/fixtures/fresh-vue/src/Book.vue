<template>
  <main>
    <h1>Book a table</h1>
    <form @submit.prevent="book">
      <label for="party-size">Party size</label>
      <input id="party-size" v-model="size" type="number" min="1" />
      <button type="submit">Book</button>
    </form>
  </main>
</template>
<script setup>
import { ref } from 'vue';
const size = ref(2);
function book() {}
</script>
