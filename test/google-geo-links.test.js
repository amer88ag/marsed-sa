"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const Geo=require("../src/platform/geo/google-workspace.js");

const point={id:"p1",name:"موقع اختبار",type:"point",coordinates:[{lat:24.7136,lon:46.6753}]};
const polygon={id:"a1",name:"أرض",type:"polygon",coordinates:[{lat:24.7,lon:46.6},{lat:24.8,lon:46.6},{lat:24.8,lon:46.7}]};

test("Street View URL uses the selected feature centroid",()=>{
  const url=new URL(Geo.streetViewUrl(point));
  assert.equal(url.origin,"https://www.google.com");
  assert.equal(url.searchParams.get("api"),"1");
  assert.equal(url.searchParams.get("map_action"),"pano");
  assert.equal(url.searchParams.get("viewpoint"),"24.7136,46.6753");
  assert.equal(Geo.streetViewUrl({type:"point",coordinates:[{lat:91,lon:0}]}),null);
});

test("nearby search URL is centered on selected point and encodes the category",()=>{
  const url=new URL(Geo.nearbyUrl(point,"pharmacies"));
  assert.equal(url.pathname,"/maps/search/");
  assert.equal(url.searchParams.get("api"),"1");
  assert.equal(url.searchParams.get("query"),"pharmacies near 24.7136,46.6753");
  assert.equal(Geo.nearbyUrl(point,"unknown category"),null);
  assert.equal(Geo.nearbyUrl(null,"pharmacies"),null);
});

test("context links round coordinates to 6 decimals (no float noise sent to Google)",()=>{
  const p={type:"point",coordinates:[{lat:24.220035287834925,lon:45.21972656250001}]};
  assert.equal(new URL(Geo.streetViewUrl(p)).searchParams.get("viewpoint"),"24.220035,45.219727");
  assert.equal(new URL(Geo.nearbyUrl(p,"hotels")).searchParams.get("query"),"hotels near 24.220035,45.219727");
});

test("context links support line and polygon centroids",()=>{
  assert.ok(Geo.streetViewUrl(polygon).includes("map_action=pano"));
  assert.ok(Geo.nearbyUrl(polygon,"restaurants").includes("restaurants"));
});
