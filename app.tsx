import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { GitViewPage } from "./ui/GitViewPage";

export default definePluginApp((app) => {
  app.slots.navPanel({ id: "git-view", title: "Git View", icon: "GitBranch", path: "git", component: GitViewPage });
});
