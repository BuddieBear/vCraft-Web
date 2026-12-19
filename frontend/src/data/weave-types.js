import { labelFor } from "./display-labels.js";

export const weaveTypes = {
  LUA_VAN: "Lụa vân", LUA_GAM: "Lụa gấm", LUA_SATIN: "Lụa satin", LUA_TWILL: "Lụa twill",
  LUA_TO_TAM_THO: "Lụa tơ tằm thô", PHU_KIEN_LUA: "Phụ kiện lụa",
};
export const weaveTypeLabel = code => labelFor(weaveTypes, code, "Loại lụa khác");
