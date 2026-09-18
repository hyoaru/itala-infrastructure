#!/usr/bin/env node
import * as cdk from "aws-cdk-lib/core";
import "dotenv/config";
import { ApplicationStage } from "../lib/stages";

const app = new cdk.App();

const staging = new ApplicationStage(app, "ItalaStaging", {
  env: {
    account: process.env.STAGING_ACCOUNT_ID,
    region: process.env.CDK_DEFAULT_REGION,
  },
  environment: "staging",
  removalPolicy: cdk.RemovalPolicy.DESTROY,
  zoneName: `staging.${process.env.APEX_DOMAIN}`,
});

cdk.Tags.of(staging).add("Environment", "Staging");
cdk.Tags.of(staging).add("Project", "Itala");

const production = new ApplicationStage(app, "ItalaProduction", {
  env: {
    account: process.env.PRODUCTION_ACCOUNT_ID,
    region: process.env.CDK_DEFAULT_REGION,
  },
  environment: "production",
  removalPolicy: cdk.RemovalPolicy.RETAIN,
  zoneName: `production.${process.env.APEX_DOMAIN}`,
});

cdk.Tags.of(production).add("Environment", "Production");
cdk.Tags.of(production).add("Project", "Itala");
