import { request } from "../api/http.js";

const pageSize = 100;

export async function loadRegisteredWorkshops(signal, fetchPage = request) {
  const workshops = [];
  for (let page = 1; ; page++) {
    const { data, pagination } = await fetchPage(`/artisans?storefront=true&limit=${pageSize}&page=${page}`, { signal });
    workshops.push(...data);
    if (!pagination?.hasNext || data.length < pageSize) return workshops;
  }
}
