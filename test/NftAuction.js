const { ethers, deployments } = require("hardhat")
const { expect } = require("chai")

describe("My auction test", async function () {
    it("Auction test", async function () {
        await main();
    });
})

async function main() {
    // 卖家、买家
    const [signer, buyer] = await ethers.getSigners()
    // 指定脚本tags部署
    await deployments.fixture(["deployNftAuction"]);

    // 从deployments读取部署产生的json文件内容
    const nftAuctionProxy = await deployments.get("NftAuctionProxy");
    // 根据合约名称、部署地址到artifacts下获取相应的合约实例
    const nftAuction = await ethers.getContractAt(
        "NftAuction",
        nftAuctionProxy.address
    );

    // 部署ERC20合约，让买家可以使用token进行出价
    const TestERC20 = await ethers.getContractFactory("TestERC20");
    const testERC20 = await TestERC20.deploy();
    await testERC20.waitForDeployment();
    const UsdcAddress = await testERC20.getAddress();
    // 测试转账
    let tx = await testERC20.connect(signer).transfer(buyer, ethers.parseEther("1000"))
    await tx.wait()

    const aggreagatorV3 = await ethers.getContractFactory("AggreagatorV3")

    // 设置ETH价格
    const priceFeedEthDeploy = await aggreagatorV3.deploy(ethers.parseEther("100"))
    const priceFeedEth = await priceFeedEthDeploy.waitForDeployment()
    const priceFeedEthAddress = await priceFeedEth.getAddress()
    console.log("ethFeed: ", priceFeedEthAddress)

    // 设置usdc价格
    const priceFeedUSDCDeploy = await aggreagatorV3.deploy(ethers.parseEther("1"))
    const priceFeedUSDC = await priceFeedUSDCDeploy.waitForDeployment()
    const priceFeedUSDCAddress = await priceFeedUSDC.getAddress()
    console.log("usdcFeed: ", await priceFeedUSDCAddress)

    // 设置两个预言机喂价地址，建议映射关系
    const token2Usd = [{
        token: ethers.ZeroAddress,
        priceFeed: priceFeedEthAddress
    }, {
        token: UsdcAddress,
        priceFeed: priceFeedUSDCAddress
    }]
    for (let i = 0; i < token2Usd.length; i++) {
        const { token, priceFeed } = token2Usd[i];
        await nftAuction.setPriceFeed(token, priceFeed);
    }
   
    // 1.部署ERC721合约
    const TestERC721 = await ethers.getContractFactory("TestERC721");
    const testERC721 = await TestERC721.deploy();
    await testERC721.waitForDeployment();
    const testERC721Address = await testERC721.getAddress();
    console.log("testERC721Address::", testERC721Address);

    // 2.给signer铸造10个NFT，tokenId分别为1-10
    for (let i = 0; i < 10; i++) {
        await testERC721.mint(signer.address, i + 1);
    }

    // 3.给拍卖的代理合约授权全局操作者
    await testERC721.connect(signer).setApprovalForAll(nftAuctionProxy.address, true);

    // 4.创建拍卖 持续10s，起拍价0.01ETH，nft的地址，nft的tokenId为1
    const tokenId = 1
    await nftAuction.createAuction(
        10,
        ethers.parseEther("0.01"),
        testERC721Address,
        tokenId
    );
    const auction = await nftAuction.auctions(0);
    console.log("创建拍卖成功：：", auction);

    // 5.购买者参与拍卖
    // ETH参与竞价
    tx = await nftAuction.connect(buyer).placeBid(0, 0, ethers.ZeroAddress, { value: ethers.parseEther("1") });
    await tx.wait()
    // USDC参与竞价，先授权所需的token数量，这里图方便设置最大值
    tx = await testERC20.connect(buyer).approve(nftAuctionProxy.address, ethers.MaxUint256)
    await tx.wait()
    tx = await nftAuction.connect(buyer).placeBid(0, ethers.parseEther("101"), UsdcAddress);
    await tx.wait()

    // 6.结束拍卖
    // 等待10s，单位是毫秒
    await new Promise((resolve) => setTimeout(resolve, 10 * 1000));
    await nftAuction.connect(signer).endAuction(0);

    // 验证结果
    const auctionResult = await nftAuction.auctions(0);
    console.log("结束拍卖后读取拍卖成功：", auctionResult);
    expect(auctionResult.highestBidder).to.equal(buyer.address);
    expect(auctionResult.highestBid).to.equal(ethers.parseEther("101"));

    // 验证NFT所有权
    const owner = await testERC721.ownerOf(tokenId);
    console.log("owner:", owner);
    expect(owner).to.equal(buyer.address);
}